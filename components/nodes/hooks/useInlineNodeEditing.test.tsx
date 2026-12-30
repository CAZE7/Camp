import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { useInlineNodeEditing } from './useInlineNodeEditing';

const mockUpdateNodeData = vi.fn();

let mockStoreState: {
  updateNodeData: typeof mockUpdateNodeData;
  nodes?: Array<{ id: string; type?: string }>;
  waterNodes?: Array<{ id: string; type?: string }>;
  readOnlyShare?: boolean;
  planView?: 'detail' | 'single-line' | 'circuits';
  viewMode?: 'electric' | 'water';
} = {
  updateNodeData: mockUpdateNodeData,
};

vi.mock('../../../store/usePlannerStore', () => ({
  usePlannerStore: Object.assign(
    vi.fn((selector: (state: typeof mockStoreState) => unknown) => selector(mockStoreState)),
    {
      getState: () => mockStoreState,
    }
  ),
}));

function renderNode(id: string) {
  const Node = () => {
    const { editingField, tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown, isEditing } =
      useInlineNodeEditing(id);
    return (
      <div>
        {isEditing('capacity') ? (
          <input
            data-testid="editor"
            value={tempValue}
            onChange={(e) => setTempValue(e.target.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <div data-testid="display" onDoubleClick={() => handleDoubleClick('capacity', 100)}>
            Kapazität
          </div>
        )}
        <span data-testid="editing">{String(editingField)}</span>
      </div>
    );
  };
  return render(React.createElement(Node));
}

describe('useInlineNodeEditing', () => {
  let errorEvents: CustomEvent[];
  const collectError = (e: Event) => {
    errorEvents.push(e as CustomEvent);
  };

  beforeEach(() => {
    mockUpdateNodeData.mockClear();
    mockStoreState = { updateNodeData: mockUpdateNodeData };
    errorEvents = [];
    window.addEventListener('planner-input-error', collectError);
  });

  afterEach(() => {
    window.removeEventListener('planner-input-error', collectError);
  });

  it('öffnet den Editor mit dem String-Wert des Vorbelegswerts', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('capacity', 100));
    expect(result.current.editingField).toBe('capacity');
    expect(result.current.tempValue).toBe('100');
  });

  it('definiert den Vorbelegswert bei undefined leer', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('label', undefined));
    expect(result.current.tempValue).toBe('');
  });

  it('übernimmt einen gültigen Zahlenwert als number', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('240'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n1', { capacity: 240 });
    expect(result.current.editingField).toBeNull();
  });

  it('übernimmt Textfelder (label) ohne Zahlenvalidierung', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('label', 'Batterie'));
    act(() => result.current.setTempValue('Aufbau'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n1', { label: 'Aufbau' });
  });

  it('behandelt chemistry nicht mehr als Freitext ohne enumFields', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('chemistry', 'LiFePO4'));
    act(() => result.current.setTempValue('Irgendwas'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
  });

  it('validiert enumFields gegen erlaubte Werte und lehnt fremde Strings ab', () => {
    const options = { enumFields: { chemistry: ['LiFePO4', 'AGM', 'Gel', 'Blei'] as const } };
    const { result } = renderHook(() => useInlineNodeEditing('n1', options));

    act(() => result.current.handleDoubleClick('chemistry', 'LiFePO4'));
    act(() => result.current.setTempValue('Blei'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n1', { chemistry: 'Blei' });

    mockUpdateNodeData.mockClear();
    act(() => result.current.handleDoubleClick('chemistry', 'Blei'));
    act(() => result.current.setTempValue('Nickel'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toContain('Blei');
  });

  it('lehnt hours > 24 mit planner-input-error ab und erlaubt hours = 24', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));

    act(() => result.current.handleDoubleClick('hours', 4));
    act(() => result.current.setTempValue('25'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert darf höchstens 24 betragen.');

    act(() => result.current.handleDoubleClick('hours', 4));
    act(() => result.current.setTempValue('24'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n1', { hours: 24 });
  });

  it('erzwingt benutzerdefinierte maxValues für numerische Felder', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1', { maxValues: { capacity: 1000 } }));

    act(() => result.current.handleDoubleClick('capacity', 200));
    act(() => result.current.setTempValue('1500'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert darf höchstens 1.000 betragen.');
  });

  it('lehnt NaN ab, sendet planner-input-error und schreibt nichts', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('abc'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(result.current.editingField).toBeNull();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert muss größer als 0 sein.');
  });

  it('lehnt 0 für Nicht-Null-Felder ab', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('0'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
  });

  it('erlaubt 0 für hours (Default-Konfiguration)', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('hours', 3));
    act(() => result.current.setTempValue('0'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n1', { hours: 0 });
  });

  it('Enter commitiert, Escape bricht ab', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('150'));
    act(() =>
      result.current.handleKeyDown({
        key: 'Enter',
      } as React.KeyboardEvent)
    );
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n1', { capacity: 150 });

    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('999'));
    act(() =>
      result.current.handleKeyDown({
        key: 'Escape',
      } as React.KeyboardEvent)
    );
    expect(result.current.editingField).toBeNull();
    expect(mockUpdateNodeData).toHaveBeenCalledTimes(1); // kein zweiter Write
  });

  it('handleBlur ohne offenen Editor ist ein No-Op', () => {
    const { result } = renderHook(() => useInlineNodeEditing('n1'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
  });

  it('Integration: Doppelklick → Tippen → Blur schreibt in den Store', () => {
    const { getByTestId } = renderNode('n42');
    fireEvent.doubleClick(getByTestId('display'));
    expect(getByTestId('editing').textContent).toBe('capacity');
    const input = getByTestId('editor') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '230' } });
    fireEvent.blur(input);
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n42', { capacity: 230 });
    expect(getByTestId('editing').textContent).toBe('null');
  });

  it('stellt den Fokus nach Enter mit preventScroll auf .react-flow__node wieder her', () => {
    const NodeInFlow = () => {
      const { tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown, isEditing } =
        useInlineNodeEditing('n-enter');
      return (
        <div className="react-flow__node" tabIndex={0} data-testid="flow-node">
          {isEditing('capacity') ? (
            <input
              autoFocus
              data-testid="editor"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <div data-testid="display" onDoubleClick={() => handleDoubleClick('capacity', 100)}>
              Kapazität
            </div>
          )}
        </div>
      );
    };

    const { getByTestId } = render(<NodeInFlow />);
    const flowNode = getByTestId('flow-node');
    const focusSpy = vi.spyOn(flowNode, 'focus');

    fireEvent.doubleClick(getByTestId('display'));
    const input = getByTestId('editor') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: '220' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockUpdateNodeData).toHaveBeenCalledWith('n-enter', { capacity: 220 });
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(flowNode);
  });

  it('stellt den Fokus nach Escape mit preventScroll auf .react-flow__node wieder her ohne zu speichern', () => {
    const NodeInFlow = () => {
      const { tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown, isEditing } =
        useInlineNodeEditing('n-esc');
      return (
        <div className="react-flow__node" tabIndex={0} data-testid="flow-node">
          {isEditing('capacity') ? (
            <input
              autoFocus
              data-testid="editor"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={handleBlur}
              onKeyDown={handleKeyDown}
            />
          ) : (
            <div data-testid="display" onDoubleClick={() => handleDoubleClick('capacity', 100)}>
              Kapazität
            </div>
          )}
        </div>
      );
    };

    const { getByTestId } = render(<NodeInFlow />);
    const flowNode = getByTestId('flow-node');
    const focusSpy = vi.spyOn(flowNode, 'focus');

    fireEvent.doubleClick(getByTestId('display'));
    const input = getByTestId('editor') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: '999' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(flowNode);
  });

  it('zieht bei Zeiger-Blur auf ein anderes Steuerelement den Fokus nicht zurück', () => {
    const NodeWithExternalControl = () => {
      const { tempValue, setTempValue, handleDoubleClick, handleBlur, handleKeyDown, isEditing } =
        useInlineNodeEditing('n-blur');
      return (
        <div>
          <div className="react-flow__node" tabIndex={0} data-testid="flow-node">
            {isEditing('capacity') ? (
              <input
                autoFocus
                data-testid="editor"
                value={tempValue}
                onChange={(e) => setTempValue(e.target.value)}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
              />
            ) : (
              <div data-testid="display" onDoubleClick={() => handleDoubleClick('capacity', 100)}>
                Kapazität
              </div>
            )}
          </div>
          <button type="button" data-testid="external-control">
            Werkzeugleiste
          </button>
        </div>
      );
    };

    const { getByTestId } = render(<NodeWithExternalControl />);
    const flowNode = getByTestId('flow-node');
    const externalButton = getByTestId('external-control');
    const focusSpy = vi.spyOn(flowNode, 'focus');

    fireEvent.doubleClick(getByTestId('display'));
    const input = getByTestId('editor') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: '180' } });
    act(() => {
      externalButton.focus();
    });

    expect(mockUpdateNodeData).toHaveBeenCalledWith('n-blur', { capacity: 180 });
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(externalButton);
  });

  it('sperrt Inline-Editing und Feld-Affordanzen im Nur-Lese-Modus (readOnlyShare=true)', () => {
    mockStoreState = { updateNodeData: mockUpdateNodeData, readOnlyShare: true };
    const { result } = renderHook(() => useInlineNodeEditing('n-ro'));

    expect(result.current.canEdit).toBe(false);

    const titleProps = result.current.getEditableFieldProps('label', 'Batterie', 'mb-2 text-sm');
    expect(titleProps.className).toBe('mb-2 text-sm');
    expect(titleProps.className).not.toContain('cursor-text');
    expect(titleProps.onDoubleClick).toBeUndefined();

    const metricProps = result.current.getEditableFieldProps('capacity', 100);
    expect(metricProps).toEqual({});

    act(() => result.current.handleDoubleClick('capacity', 100));
    expect(result.current.editingField).toBeNull();
    expect(result.current.isEditing('capacity')).toBe(false);

    act(() => result.current.setTempValue('ungueltig'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(0);
  });

  it('schließt einen aktiven Editor sofort beim Wechsel in den Nur-Lese-Modus ohne zu speichern', () => {
    mockStoreState = { updateNodeData: mockUpdateNodeData, readOnlyShare: false };
    const { result, rerender } = renderHook(() => useInlineNodeEditing('n-mid'));

    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('ungueltig'));
    expect(result.current.editingField).toBe('capacity');
    expect(result.current.isEditing('capacity')).toBe(true);

    mockStoreState = { updateNodeData: mockUpdateNodeData, readOnlyShare: true };
    rerender();

    expect(result.current.canEdit).toBe(false);
    expect(result.current.editingField).toBeNull();
    expect(result.current.isEditing('capacity')).toBe(false);

    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(0);

    // Ein späterer Rückwechsel in den Bearbeitungsmodus öffnet den alten Editor nicht erneut.
    mockStoreState = { updateNodeData: mockUpdateNodeData, readOnlyShare: false };
    rerender();
    expect(result.current.canEdit).toBe(true);
    expect(result.current.editingField).toBeNull();
  });

  it('behält Inline-Editing und cursor-text in der Einlinien-Ansicht bei (canMutatePlan=true)', () => {
    mockStoreState = {
      updateNodeData: mockUpdateNodeData,
      readOnlyShare: false,
      planView: 'single-line',
    };
    const { result } = renderHook(() => useInlineNodeEditing('n-single'));

    expect(result.current.canEdit).toBe(true);
    const props = result.current.getEditableFieldProps('capacity', 120, 'text-xs');
    expect(props.className).toContain('cursor-text');
    expect(props.className).toContain('text-xs');
    expect(typeof props.onDoubleClick).toBe('function');

    act(() => props.onDoubleClick?.());
    expect(result.current.editingField).toBe('capacity');
    act(() => result.current.setTempValue('150,5'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('n-single', { capacity: 150.5 });
  });

  it.each([
    { nodeType: 'battery', field: 'capacity', invalidValue: '100001', expectedLimit: '100.000' },
    { nodeType: 'powerstation', field: 'capacityWh', invalidValue: '100001', expectedLimit: '100.000' },
    { nodeType: 'busbar', field: 'rating', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'fusedBusbar', field: 'rating', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'fuse', field: 'rating', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'mainSwitch', field: 'rating', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'charger', field: 'amps', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'mpptController', field: 'amps', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'dcdcCharger', field: 'amps', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'acBatteryCharger', field: 'amps', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'consumer', field: 'watts', invalidValue: '100001', expectedLimit: '100.000' },
    { nodeType: 'consumer230v', field: 'watts', invalidValue: '100001', expectedLimit: '100.000' },
    { nodeType: 'inverter', field: 'watts', invalidValue: '100001', expectedLimit: '100.000' },
    { nodeType: 'shorePower', field: 'rating', invalidValue: '10001', expectedLimit: '10.000' },
    { nodeType: 'transferSwitch', field: 'transferSwitchAmps', invalidValue: '1001', expectedLimit: '1.000' },
    { nodeType: 'electroblock', field: 'amps', invalidValue: '1001', expectedLimit: '1.000' },
    { nodeType: 'solar', field: 'vmp', invalidValue: '2000', expectedLimit: '1.500' },
    { nodeType: 'shunt', field: 'rating', invalidValue: '10001', expectedLimit: '10.000' },
  ])(
    'lehnt Überschreitung der Schema-Obergrenze für $nodeType.$field über Store-Lookup mit deutscher Formatierung ab',
    ({ nodeType, field, invalidValue, expectedLimit }) => {
      mockStoreState = {
        updateNodeData: mockUpdateNodeData,
        nodes: [{ id: 'node-schema', type: nodeType }],
      };
      const { result } = renderHook(() => useInlineNodeEditing('node-schema'));

      act(() => result.current.handleDoubleClick(field, 10));
      act(() => result.current.setTempValue(invalidValue));
      act(() => result.current.handleBlur());

      expect(mockUpdateNodeData).not.toHaveBeenCalled();
      expect(result.current.editingField).toBeNull();
      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0]!.detail).toBe(`Der Wert darf höchstens ${expectedLimit} betragen.`);
    }
  );

  it('erzwingt Schema-Untergrenzen (> 0) über nodeType-Override und bricht vor buildPatch ab', () => {
    const buildPatch = vi.fn((field: string, value: string | number) => ({ [field]: value }));
    const { result } = renderHook(() =>
      useInlineNodeEditing('isolated-1', { nodeType: 'battery', buildPatch })
    );

    act(() => result.current.handleDoubleClick('peukertExponent', 1.1));
    act(() => result.current.setTempValue('0,5'));
    act(() => result.current.handleBlur());

    expect(buildPatch).not.toHaveBeenCalled();
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert muss mindestens 1 betragen.');
  });

  it('bricht vor buildPatch und updateNodeData ab, wenn vmp die Solar-Obergrenze überschreitet', () => {
    const buildPatch = vi.fn((field: string, value: string | number) =>
      field === 'vmp' ? { vmp: value, voltage: undefined } : { [field]: value }
    );
    mockStoreState = {
      updateNodeData: mockUpdateNodeData,
      nodes: [{ id: 'solar-1', type: 'solar' }],
    };
    const { result } = renderHook(() => useInlineNodeEditing('solar-1', { buildPatch }));

    act(() => result.current.handleDoubleClick('vmp', 18));
    act(() => result.current.setTempValue('2000'));
    act(() => result.current.handleBlur());

    expect(buildPatch).not.toHaveBeenCalled();
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert darf höchstens 1.500 betragen.');
  });

  it('bevorzugt explizite maxValues- und zeroAllowedFields-Overrides gegenüber Schema-Werten', () => {
    mockStoreState = {
      updateNodeData: mockUpdateNodeData,
      nodes: [{ id: 'bat-override', type: 'battery' }],
    };
    const { result } = renderHook(() =>
      useInlineNodeEditing('bat-override', {
        maxValues: { capacity: 500 },
        zeroAllowedFields: ['capacity'],
      })
    );

    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('0'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).toHaveBeenCalledWith('bat-override', { capacity: 0 });

    mockUpdateNodeData.mockClear();
    act(() => result.current.handleDoubleClick('capacity', 100));
    act(() => result.current.setTempValue('600'));
    act(() => result.current.handleBlur());
    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert darf höchstens 500 betragen.');
  });

  it('löst den Bauteiltyp auch für Wasser-Knoten (waterNodes) zum Commit-Zeitpunkt auf', () => {
    mockStoreState = {
      updateNodeData: mockUpdateNodeData,
      nodes: [],
      waterNodes: [{ id: 'tank-1', type: 'freshWaterTank' }],
    };
    const { result } = renderHook(() => useInlineNodeEditing('tank-1'));

    act(() => result.current.handleDoubleClick('capacityLiters', 80));
    act(() => result.current.setTempValue('2500'));
    act(() => result.current.handleBlur());

    expect(mockUpdateNodeData).not.toHaveBeenCalled();
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]!.detail).toBe('Der Wert darf höchstens 2.000 betragen.');
  });
});
