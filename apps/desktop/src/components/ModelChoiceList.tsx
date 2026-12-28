import { useId, useState, type ReactNode, type Ref } from "react";

import { MODEL_CHOICE_COPY, MODEL_SCAN_COPY } from "../copy";
import { ProviderLogo } from "./ProviderLogo";
import { SetByItBadge } from "./ManagedPolicy";
import { isManagedSettingLocked, type ProviderId } from "../shared/openAdminOS";
import { copyTextToClipboard } from "../shared/clipboard";
import { useAppState } from "../state";
import type { ChoiceOption } from "../setup/model-choice";

/**
 * One radio group of what can answer in Chat (mockup 32, section B), used
 * by the first-launch scan and by Chat's model choice. Native radios keep
 * arrow-key movement and announcements; a hosted row always says where
 * prompts go, in amber.
 */
export function ModelChoiceList({
  ref,
  className = "",
  options,
  selected,
  onSelect,
  disabled = false,
  errors = {},
  retrying = null,
  onRetry,
  label = MODEL_CHOICE_COPY.groupLabel,
}: {
  ref?: Ref<HTMLDivElement>;
  className?: string;
  options: readonly ChoiceOption[];
  selected: ProviderId | null;
  onSelect: (id: ProviderId) => void;
  disabled?: boolean;
  /** A failed start or switch, written under its own row. */
  errors?: Readonly<Partial<Record<ProviderId, ReactNode>>>;
  retrying?: ProviderId | null;
  onRetry?: (id: ProviderId) => void;
  label?: string;
}) {
  const name = useId();
  // The host lists only providers the IT policy file allows; a locked one says who set it.
  const { state } = useAppState();
  const lockedProvider = isManagedSettingLocked(state.managedPolicy, "defaultProvider")
    ? state.managedPolicy?.values.defaultProvider
    : undefined;
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={`rounded-lg bg-[var(--color-surface)] p-1 ring-1 ring-inset ring-[var(--color-border-soft)] ${className}`}>
      {options.map((option) => {
        const id = `${name}-${option.providerId}`;
        const error = errors[option.providerId];
        const signedOut = option.action === "sign-in";
        const signInRetry = option.noRetry ? undefined : onRetry;
        return (
          <div key={option.providerId} data-provider={option.providerId}>
            <label
              htmlFor={id}
              className={`grid grid-cols-[16px_20px_minmax(0,1fr)_auto] items-start gap-x-3 rounded-md px-3 py-2.5 transition-colors duration-150 ${
                option.unavailable ? "cursor-default" : "cursor-pointer hover:bg-[var(--color-hover)] has-[:checked]:bg-[var(--color-active)]"
              }`}
            >
              <input
                id={id}
                type="radio"
                name={name}
                value={option.providerId}
                checked={selected === option.providerId}
                disabled={disabled || option.unavailable}
                onChange={() => onSelect(option.providerId)}
                className="model-choice-radio mt-[3px]"
              />
              {/* Decorative: the name is next to it. */}
              <span className="mt-px">
                <ProviderLogo provider={option.providerId} size={18} />
              </span>
              <span className="min-w-0 text-base font-medium leading-5 text-[var(--color-text)]">{option.name}</span>
              <span className="col-start-3 col-end-5 row-start-2 min-w-0 [overflow-wrap:anywhere]">
                <span className={`mt-0.5 block text-sm leading-5 ${option.where === "hosted" && !option.unavailable ? "text-[var(--color-warning)]" : "text-[var(--color-text-soft)]"}`}>
                  {option.whereLine}
                  {option.signInCommand && (
                    <> Run <code className="select-text font-mono text-[0.92em]">{option.signInCommand}</code> in a terminal, {option.noRetry ? MODEL_CHOICE_COPY.thenTestInSettings : MODEL_CHOICE_COPY.thenCheckAgain}</>
                  )}
                </span>
                {option.providerId === lockedProvider ? <SetByItBadge className="mt-1" /> : null}
              </span>
              {/* A failed check keeps its state in view next to Retry; an endpoint that was not contacted, or a row a finished check ruled out, gets no Retry. */}
              {option.unavailable && onRetry && !signedOut && !option.notContacted && !option.noRetry ? (
                <span className="col-start-4 row-start-1 flex items-center gap-1.5">
                  <span className="max-w-[116px] pt-px text-right text-xs leading-5 text-[var(--color-text-muted)]">{option.state}</span>
                  <button
                    type="button"
                    data-retry={option.providerId}
                    disabled={disabled || retrying !== null}
                    onClick={(event) => {
                      event.preventDefault();
                      onRetry(option.providerId);
                    }}
                    aria-label={MODEL_SCAN_COPY.retryLabel(option.name)}
                    className="rounded-sm px-1.5 text-xs font-medium text-[var(--color-text-soft)] underline underline-offset-2 hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] disabled:opacity-60"
                  >
                    {retrying === option.providerId ? MODEL_SCAN_COPY.checking : MODEL_SCAN_COPY.retry}
                  </button>
                </span>
              ) : (
                <span className="col-start-4 row-start-1 max-w-[116px] pt-px text-right text-xs leading-5 text-[var(--color-text-muted)]">{option.state}</span>
              )}
            </label>
            {signedOut && (option.signInCommand || signInRetry) && (
              <SignedOutRowActions
                option={option}
                retryDisabled={disabled || retrying !== null}
                checking={retrying === option.providerId}
                onRetry={signInRetry}
              />
            )}
            {error ? (
              <p role="alert" className="px-3 pb-2 pl-[72px] text-xs leading-5 text-[var(--color-danger)]">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

const rowActionClass = "rounded-sm text-xs font-medium text-[var(--color-text-soft)] underline underline-offset-2 hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus)] disabled:opacity-60";

function SignedOutRowActions({
  option,
  retryDisabled,
  checking,
  onRetry,
}: {
  option: ChoiceOption;
  retryDisabled: boolean;
  checking: boolean;
  onRetry?: (id: ProviderId) => void;
}) {
  const { signInCommand } = option;
  const [feedback, setFeedback] = useState<"copied" | "failed">();

  const copy = async (command: string) => {
    try {
      await copyTextToClipboard(command);
      setFeedback("copied");
    } catch {
      setFeedback("failed");
    }
  };

  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2.5 pl-[72px]">
      {signInCommand && (
        <button
          type="button"
          className={rowActionClass}
          aria-label={MODEL_SCAN_COPY.copySignInCommandLabel(option.name)}
          onClick={() => void copy(signInCommand)}
        >
          {MODEL_CHOICE_COPY.copySignInCommand}
        </button>
      )}
      {onRetry && (
        <button
          type="button"
          data-retry={option.providerId}
          disabled={retryDisabled}
          onClick={() => onRetry(option.providerId)}
          aria-label={MODEL_SCAN_COPY.retryLabel(option.name)}
          className={rowActionClass}
        >
          {checking ? MODEL_SCAN_COPY.checking : MODEL_CHOICE_COPY.checkAgain}
        </button>
      )}
      {feedback && (
        <span role="status" className="basis-full text-xs text-[var(--color-text-soft)]">
          {feedback === "copied" ? MODEL_CHOICE_COPY.signInCommandCopied : MODEL_CHOICE_COPY.signInCommandCopyFailed}
        </span>
      )}
    </div>
  );
}
