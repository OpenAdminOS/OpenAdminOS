import { ONBOARDING_COPY } from "../copy";
import { IconCheck } from "../components/icons";

export function OnboardingSteps({ current }: { current: 0 | 1 | 2 | 3 }) {
  return (
    <ol aria-label={ONBOARDING_COPY.stepsLabel} className="onboarding-steps flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm">
      {ONBOARDING_COPY.steps.map((label, index) => {
        const state = index < current ? "done" : index === current ? "current" : "next";
        return (
          <li key={label} data-state={state} aria-current={state === "current" ? "step" : undefined} className="flex items-center gap-2">
            {index > 0 ? <span aria-hidden="true" className="onboarding-step-rule h-px w-2 sm:w-4" /> : null}
            <span aria-hidden="true" className="onboarding-step-mark flex h-[18px] w-[18px] items-center justify-center rounded-full text-[11px] font-semibold tabular-nums">
              {state === "done" ? <IconCheck size={11} /> : index + 1}
            </span>
            <span className="onboarding-step-label">
              {label}
              {state === "done" ? <span className="sr-only">, {ONBOARDING_COPY.done}</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
