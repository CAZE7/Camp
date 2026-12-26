import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InspectorReadOnlyContext } from './InspectorSection';
import { WaterPipeInspector } from './WaterPipeInspector';

const setWaterEdges = vi.fn();
vi.mock('../../store/usePlannerStore', () => ({
  usePlannerStore: (selector: (state: { setWaterEdges: typeof setWaterEdges }) => unknown) =>
    selector({ setWaterEdges }),
}));

describe('WaterPipeInspector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows water-specific fields without electrical fuse fields', () => {
    render(
      <WaterPipeInspector
        edge={{
          id: 'w1',
          source: 'a',
          target: 'b',
          type: 'waterPipe',
          data: { pipeType: 'fresh', length: 2 },
        }}
        onChangeLength={vi.fn()}
      />
    );
    expect(screen.getByText('Wasserleitung')).toBeInTheDocument();
    expect(screen.getByLabelText('Leitungsart')).toHaveValue('fresh');
    expect(screen.queryByText(/Sicherung/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Kabelquerschnitt/)).not.toBeInTheDocument();
  });

  it('updates the pipe length with a positive value', () => {
    const onChangeLength = vi.fn();
    render(
      <WaterPipeInspector
        edge={{ id: 'w1', source: 'a', target: 'b', type: 'waterPipe', data: { length: 2 } }}
        onChangeLength={onChangeLength}
      />
    );
    fireEvent.change(screen.getByLabelText('Länge in Metern'), { target: { value: '3.5' } });
    expect(onChangeLength).toHaveBeenCalledWith('w1', 3.5);
  });

  it('disables pipe controls and blocks store mutations when readOnly prop is true', () => {
    const onChangeLength = vi.fn();
    render(
      <WaterPipeInspector
        edge={{
          id: 'w1',
          source: 'a',
          target: 'b',
          type: 'waterPipe',
          data: { pipeType: 'fresh', length: 2.5 },
        }}
        onChangeLength={onChangeLength}
        readOnly
      />
    );

    const pipeTypeSelect = screen.getByLabelText('Leitungsart');
    const diameterSelect = screen.getByLabelText('Innendurchmesser (mm)');
    const lengthInput = screen.getByLabelText('Länge in Metern');

    expect(pipeTypeSelect).toBeDisabled();
    expect(diameterSelect).toBeDisabled();
    expect(lengthInput).toBeDisabled();

    fireEvent.change(pipeTypeSelect, { target: { value: 'gray' } });
    fireEvent.change(diameterSelect, { target: { value: '12' } });
    fireEvent.change(lengthInput, { target: { value: '4.5' } });

    expect(setWaterEdges).not.toHaveBeenCalled();
    expect(onChangeLength).not.toHaveBeenCalled();
  });

  it('respects InspectorReadOnlyContext when readOnly prop is omitted', () => {
    const onChangeLength = vi.fn();
    render(
      <InspectorReadOnlyContext.Provider value={true}>
        <WaterPipeInspector
          edge={{
            id: 'w1',
            source: 'a',
            target: 'b',
            type: 'waterPipe',
            data: { pipeType: 'gray', length: 3 },
          }}
          onChangeLength={onChangeLength}
        />
      </InspectorReadOnlyContext.Provider>
    );

    const pipeTypeSelect = screen.getByLabelText('Leitungsart');
    const diameterSelect = screen.getByLabelText('Innendurchmesser (mm)');
    const lengthInput = screen.getByLabelText('Länge in Metern');

    expect(pipeTypeSelect).toBeDisabled();
    expect(diameterSelect).toBeDisabled();
    expect(lengthInput).toBeDisabled();

    fireEvent.change(pipeTypeSelect, { target: { value: 'fresh' } });
    fireEvent.change(diameterSelect, { target: { value: '19' } });
    fireEvent.change(lengthInput, { target: { value: '5' } });

    expect(setWaterEdges).not.toHaveBeenCalled();
    expect(onChangeLength).not.toHaveBeenCalled();
  });
});
