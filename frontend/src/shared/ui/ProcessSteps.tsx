import { Icon } from './Icon.tsx';

export function ProcessSteps({ label, steps, current }: {
  label: string;
  steps: readonly string[];
  current?: number;
}) {
  return (
    <ol
      className="process-steps"
      aria-label={label}
    >
      {steps.map((step, index) => (
        <li
          key={step}
          aria-current={current === index ? 'step' : undefined}
          className={current !== undefined && index < current ? 'process-step--complete' : ''}
        >
          <span
            className="process-step-marker"
            aria-hidden="true"
          >
            {current !== undefined && index < current
              ? <Icon name="check" size={15} />
              : index + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
