import { cn } from '../../lib/cn';
import { Icon } from '../ui/Icon';

export interface StepItem {
  id: number;
  label: string;
}

export function OnboardingStepper({
  steps,
  currentStep,
}: {
  steps: StepItem[];
  currentStep: number;
}) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between text-xs font-medium text-on-surface-variant">
        <span>
          {currentStep} / {steps.length}
        </span>
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {steps.map((step) => {
          const done = step.id < currentStep;
          const active = step.id === currentStep;
          return (
            <div key={step.id} className="space-y-1.5">
              <div
                className={cn(
                  'h-1.5 w-full rounded-full transition-colors',
                  done || active ? 'bg-primary' : 'bg-surface-container-high',
                )}
              />
              <div
                className={cn(
                  'flex items-center gap-1 text-[11px] font-medium truncate',
                  done || active ? 'text-primary' : 'text-on-surface-variant',
                )}
              >
                {done && <Icon name="check" size="xs" />}
                <span className="truncate">{step.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
