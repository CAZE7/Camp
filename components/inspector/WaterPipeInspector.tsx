import { ValidatingInput, COMMON_RULES } from '../ui/ValidatingInput';
import { usePlannerStore } from '../../store/usePlannerStore';
import { type PlannerWaterEdge } from '../../store/slices/types';
import { WATER_PIPE_INNER_DIAMETERS, type WaterPipeType } from '../../lib/water';
import { useInspectorReadOnly } from './InspectorSection';

function normalizePipeType(value: unknown): WaterPipeType {
  if (value === 'gray' || value === 'hot' || value === 'fresh') return value;
  return 'fresh';
}

export function WaterPipeInspector({
  edge,
  onChangeLength,
  readOnly,
}: {
  edge: PlannerWaterEdge;
  onChangeLength: (id: string, length: number) => void;
  readOnly?: boolean;
}) {
  const setWaterEdges = usePlannerStore((state) => state.setWaterEdges);
  const contextReadOnly = useInspectorReadOnly();
  const isReadOnly = readOnly ?? contextReadOnly;
  const pipeType = normalizePipeType(edge.data?.pipeType);
  const innerDiameterMm =
    typeof edge.data?.innerDiameterMm === 'number' && Number.isFinite(edge.data.innerDiameterMm)
      ? String(edge.data.innerDiameterMm)
      : '';

  const updateEdgeData = (patch: Record<string, unknown>) => {
    if (isReadOnly) return;
    setWaterEdges((items) =>
      items.map((item) => (item.id === edge.id ? { ...item, data: { ...item.data, ...patch } } : item))
    );
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-foreground">Wasserleitung</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Kaltwasser ist blau, Warmwasser rot und Abwasser grau gestrichelt dargestellt.
        </p>
      </div>
      <div>
        <label htmlFor={`${edge.id}-pipe-type`} className="mb-1 block text-sm font-medium text-foreground">
          Leitungsart
        </label>
        <select
          id={`${edge.id}-pipe-type`}
          value={pipeType}
          disabled={isReadOnly}
          onChange={(event) => updateEdgeData({ pipeType: normalizePipeType(event.target.value) })}
          className="insp-field__input"
        >
          <option value="fresh">Frischwasser (Kaltwasser)</option>
          <option value="hot">Warmwasser</option>
          <option value="gray">Abwasser</option>
        </select>
      </div>
      <div>
        <label
          htmlFor={`${edge.id}-pipe-diameter`}
          className="mb-1 block text-sm font-medium text-foreground"
        >
          Innendurchmesser (mm)
        </label>
        <select
          id={`${edge.id}-pipe-diameter`}
          value={innerDiameterMm}
          disabled={isReadOnly}
          onChange={(event) => {
            const raw = event.target.value;
            updateEdgeData({
              innerDiameterMm: raw === '' ? undefined : Number(raw),
            });
          }}
          className="insp-field__input"
        >
          <option value="">— nicht angegeben —</option>
          {WATER_PIPE_INNER_DIAMETERS.map((mm) => (
            <option key={mm} value={mm}>
              {mm} mm
            </option>
          ))}
        </select>
        <p className="insp-field__help mt-1">
          Richtwerte: 10–12 mm für Druckleitungen (16 mm bei &gt; 15 L/min), 19–25 mm für Abwasser.
        </p>
      </div>
      <div>
        <label htmlFor={`${edge.id}-pipe-length`} className="mb-1 block text-sm font-medium text-foreground">
          Länge in Metern
        </label>
        <ValidatingInput
          id={`${edge.id}-pipe-length`}
          min="0.1"
          step="0.1"
          isFloat
          disabled={isReadOnly}
          value={edge.data?.length ?? 2}
          rules={[COMMON_RULES.strictlyPositive]}
          onValidChange={(value) => {
            if (isReadOnly) return;
            onChangeLength(edge.id, value);
          }}
          className="insp-field__input"
        />
      </div>
    </div>
  );
}
