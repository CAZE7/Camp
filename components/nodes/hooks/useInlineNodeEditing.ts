'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlannerStore } from '../../../store/usePlannerStore';
import { selectPlannerCapabilities } from '../../../store/plannerCapabilities';
import { getNumericFieldBounds } from '../../../lib/nodeSchema';
import { parseDecimalString } from '../../../lib/units';
import { cn } from '../../../lib/utils';
import type { NodeDataPatch } from '../types';

/**
 * Gemeinsames Inline-Editing für Planer-Nodes (AGENTS.md M6-2).
 *
 * Vorher kopierten alle 11 Node-Komponenten denselben Block aus
 * Double-Click-Editor, Numeric-Validierung und Error-Broadcast. Diese Kopien
 * waren ein Drift-Risiko: ein Fix in einer Node (z. B. Escape bricht ab)
 * erreichte die anderen nicht. Das Hook ist jetzt die einzige Stelle.
 *
 * Verhalten:
 *  - Double-Click auf ein Feld öffnet einen Inline-Input mit dem alten Wert.
 *  - Textfelder (`label`) werden unvalidiert übernommen.
 *  - Enum-Felder (`enumFields`) müssen einem der erlaubten Werte entsprechen.
 *  - Alle anderen Felder müssen endliche Zahlen > 0 sein (`zeroAllowedFields`
 *    erlaubt 0) und werden gegen die Schema-Grenzen aus `NODE_DATA_SCHEMA`
 *    (sowie explizite `maxValues`-Overrides) geprüft.
 *  - Ungültige Eingaben senden ein `planner-input-error`-CustomEvent
 *    (PlannerDashboard blendet es als Toast ein) und verwerfen den Edit.
 *  - Enter und Blur committen, Escape bricht ab (Verbesserung ggü. Kopie).
 */

/** Felder, die Freitext sind und keine Zahlenvalidierung durchlaufen. */
const DEFAULT_TEXT_FIELDS = ['label'] as const;
/** Felder, bei denen 0 ein zulässiger Wert ist (sonst > 0). */
const DEFAULT_ZERO_ALLOWED_FIELDS = ['hours'] as const;
/** Standard-Obergrenzen (inklusive) als Fallback ohne aufgelösten Bauteiltyp. */
const DEFAULT_MAX_VALUES: Readonly<Record<string, number>> = {
  hours: 24,
};

function formatSchemaNumber(value: number): string {
  return value.toLocaleString('de-DE');
}

function resolveNodeType(id: string, explicitNodeType?: string): string | undefined {
  if (explicitNodeType) return explicitNodeType;
  if (typeof usePlannerStore.getState !== 'function') return undefined;
  const state = usePlannerStore.getState();
  return (
    state.nodes?.find((node) => node.id === id)?.type ??
    state.waterNodes?.find((node) => node.id === id)?.type
  );
}

export interface InlineNodeEditingOptions<K extends string = string> {
  /** Feldnamen, die als Freitext behandelt werden. Standard: label. */
  textFields?: readonly string[];
  /** Feldnamen, bei denen 0 erlaubt ist. Standard: hours. */
  zeroAllowedFields?: readonly string[];
  /** Erlaubte Enum-Werte je Feldname (z. B. chemistry). */
  enumFields?: Readonly<Record<string, readonly string[]>>;
  /** Explizite obere Schranken (inklusive) je Zahlenfeld; überschreiben Schema-Obergrenzen. */
  maxValues?: Readonly<Record<string, number>>;
  /** Optionaler Bauteiltyp-Override (v. a. für isolierte Tests ohne Store-Knoten). */
  nodeType?: string;
  /** Optionaler Patch-Builder zum Überschreiben von `{ [field]: value }` beim Commit. */
  buildPatch?: (field: K, value: string | number) => NodeDataPatch;
}

export interface EditableFieldProps {
  className?: string;
  onDoubleClick?: () => void;
}

export interface InlineNodeEditing<K extends string = string> {
  /** Ob Inline-Bearbeitung aktuell erlaubt ist (`capabilities.canMutatePlan`). */
  canEdit: boolean;
  /** Aktuell in Bearbeitung befindliches Feld oder null. */
  editingField: K | null;
  /** Rohtext des Eingabefelds. */
  tempValue: string;
  setTempValue: (value: string) => void;
  /** Öffnet den Editor für `field` vorbelegt mit `currentValue`. */
  handleDoubleClick: (field: K, currentValue: string | number | undefined) => void;
  /** Validiert und schreibt den Wert in den Store; Blur-Handler. */
  handleBlur: () => void;
  /** Enter commitiert, Escape bricht ab; KeyDown-Handler des Inputs. */
  handleKeyDown: (event: React.KeyboardEvent) => void;
  /** Bequemlichkeit fürs JSX: `isEditing('capacity')` statt Vergleich. */
  isEditing: (field: K) => boolean;
  /** Schließt den Editor ohne zu schreiben. */
  cancelEditing: () => void;
  /** Liefert bedingte `className` (inkl. `cursor-text`) und `onDoubleClick`-Props für ein editierbares Feld. */
  getEditableFieldProps: (
    field: K,
    currentValue: string | number | undefined,
    baseClassName?: string
  ) => EditableFieldProps;
}

function dispatchInputError(message: string): void {
  window.dispatchEvent(new CustomEvent('planner-input-error', { detail: message }));
}

export function useInlineNodeEditing<K extends string = string>(
  id: string,
  options: InlineNodeEditingOptions<K> = {}
): InlineNodeEditing<K> {
  const updateNodeData = usePlannerStore((state) => state.updateNodeData);
  const canEdit = usePlannerStore(selectPlannerCapabilities).canMutatePlan;
  const [editingField, setEditingField] = useState<K | null>(null);
  const [tempValue, setTempValue] = useState<string>('');
  const pendingFocusTargetRef = useRef<HTMLElement | null>(null);

  // Render-Zeit-Abgleich statt setState im Effect (react-hooks/set-state-in-effect):
  // Schließt einen aktiven Inline-Editor sofort, sobald `canMutatePlan` false wird.
  const [syncedCanEdit, setSyncedCanEdit] = useState(canEdit);
  if (syncedCanEdit !== canEdit) {
    setSyncedCanEdit(canEdit);
    if (!canEdit) {
      setEditingField(null);
    }
  }

  useEffect(() => {
    if (!canEdit) {
      pendingFocusTargetRef.current = null;
      return;
    }
    if (editingField !== null) return;
    const target = pendingFocusTargetRef.current;
    if (!target) return;
    pendingFocusTargetRef.current = null;
    if (target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }, [canEdit, editingField]);

  const textFields = options.textFields ?? DEFAULT_TEXT_FIELDS;
  const zeroAllowedFields = options.zeroAllowedFields ?? DEFAULT_ZERO_ALLOWED_FIELDS;
  const enumFields = options.enumFields;
  const explicitMaxValues = options.maxValues;
  const explicitNodeType = options.nodeType;

  const handleDoubleClick = useCallback(
    (field: K, currentValue: string | number | undefined) => {
      if (!canEdit) return;
      pendingFocusTargetRef.current = null;
      setEditingField(field);
      setTempValue(String(currentValue ?? ''));
    },
    [canEdit]
  );

  const cancelEditing = useCallback(() => setEditingField(null), []);

  const handleBlur = useCallback(() => {
    if (!canEdit) {
      setEditingField(null);
      return;
    }
    if (!editingField) return;
    const field: string = editingField;
    const isText = textFields.includes(field);
    const allowedEnumValues = enumFields?.[field];

    let finalValue: string | number = tempValue;
    if (allowedEnumValues !== undefined) {
      if (!allowedEnumValues.includes(tempValue)) {
        dispatchInputError(`Ungültiger Wert. Erlaubt: ${allowedEnumValues.join(', ')}.`);
        setEditingField(null);
        return;
      }
      finalValue = tempValue;
    } else if (!isText) {
      // Nachtest (Komma-Bug): `Number("12,5")` ist NaN — der Inline-Editor
      // verwarf deutsche Dezimalzahlen als „ungültig“. Derselbe strenge
      // Parser wie in den Inspektor-Feldern liest Komma und Punkt.
      const parsed = parseDecimalString(tempValue);
      const allowsZero = zeroAllowedFields.includes(field);
      if (parsed === null || !Number.isFinite(parsed) || parsed < 0 || (!allowsZero && parsed === 0)) {
        dispatchInputError(allowsZero ? 'Gib eine Zahl ab 0 ein.' : 'Der Wert muss größer als 0 sein.');
        setEditingField(null);
        return;
      }
      const nodeType = resolveNodeType(id, explicitNodeType);
      const schemaBounds = getNumericFieldBounds(nodeType, field);
      const minValue = schemaBounds?.min;
      if (minValue !== undefined && parsed < minValue) {
        dispatchInputError(`Der Wert muss mindestens ${formatSchemaNumber(minValue)} betragen.`);
        setEditingField(null);
        return;
      }
      const maxValue = explicitMaxValues?.[field] ?? schemaBounds?.max ?? DEFAULT_MAX_VALUES[field];
      if (maxValue !== undefined && parsed > maxValue) {
        dispatchInputError(`Der Wert darf höchstens ${formatSchemaNumber(maxValue)} betragen.`);
        setEditingField(null);
        return;
      }
      finalValue = parsed;
    }
    const patch = options.buildPatch ? options.buildPatch(editingField, finalValue) : { [field]: finalValue };
    updateNodeData(id, patch);
    setEditingField(null);
    // textFields/zeroAllowedFields/enumFields/maxValues sind stabil (Modul-Konstanten
    // oder Moduleigene Objekte der aufrufenden Komponente); ein Re-Memoing pro
    // Render wäre Rauschen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, editingField, tempValue, id, explicitNodeType, updateNodeData, options.buildPatch]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (!canEdit) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        const nodeWrapper =
          event.currentTarget instanceof Element
            ? event.currentTarget.closest<HTMLElement>('.react-flow__node')
            : null;
        pendingFocusTargetRef.current = nodeWrapper;
      }
      if (event.key === 'Enter') {
        handleBlur();
      } else if (event.key === 'Escape') {
        setEditingField(null);
      }
    },
    [canEdit, handleBlur]
  );

  const isEditing = useCallback((field: K) => canEdit && editingField === field, [canEdit, editingField]);

  const getEditableFieldProps = useCallback(
    (field: K, currentValue: string | number | undefined, baseClassName?: string): EditableFieldProps => {
      const className = cn(baseClassName, canEdit && 'cursor-text') || undefined;
      if (!canEdit) {
        return className ? { className } : {};
      }
      return {
        ...(className ? { className } : {}),
        onDoubleClick: () => handleDoubleClick(field, currentValue),
      };
    },
    [canEdit, handleDoubleClick]
  );

  return {
    canEdit,
    editingField: canEdit ? editingField : null,
    tempValue,
    setTempValue,
    handleDoubleClick,
    handleBlur,
    handleKeyDown,
    isEditing,
    cancelEditing,
    getEditableFieldProps,
  };
}
