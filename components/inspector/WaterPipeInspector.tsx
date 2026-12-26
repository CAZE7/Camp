import { ValidatingInput, COMMON_RULES } from '../ui/ValidatingInput';
import { usePlannerStore } from '../../store/usePlannerStore';
import { type PlannerWaterEdge } from '../../store/slices/types';
import { useInspectorReadOnly } from './InspectorSection';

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
  const pipeType = edge.data?.pipeType === 'gray' ? 'gray' : 'fresh';

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold text-foreground">Wasserleitung</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Frischwasser ist durchgezogen, Abwasser gestrichelt dargestellt.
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
          onChange={(event) => {
            if (isReadOnly) return;
            setWaterEdges((items) =>
              items.map((item) =>
                item.id === edge.id
                  ? {
                      ...item,
                      data: { ...item.data, pipeType: event.target.value === 'gray' ? 'gray' : 'fresh' },
                    }
                  : item
              )
            );
          }}
          className="insp-field__input"
        >
          <option value="fresh">Frischwasser</option>
          <option value="gray">Abwasser</option>
        </select>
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
      <p className="rounded-lg bg-accent p-3 text-sm text-foreground">
        Rohrdurchmesser und Anschlussstücke hängen von Pumpe und Armaturen ab und müssen vor dem Einkauf
        geprüft werden.
      </p>
    </div>
  );
}
