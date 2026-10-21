import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';

/** Authentication R5: guests see the link prompt after their 10th completed match. */
export const GUEST_LINK_PROMPT_MATCHES = 10;

export interface LinkPromptState {
  completedMatches: number;
  accountLinked: boolean;
  showLinkPrompt: boolean;
}

/**
 * Guest link prompt (APP-11) state for the profile payload.
 * `accountLinked` = any active provider other than Guest (also the purchase gate).
 * The prompt shows once: guest, ≥ 10 completed matches, not yet dismissed.
 */
export function linkPromptState(
  providers: readonly AuthType[],
  completedMatches: number | null | undefined,
  linkPromptDismissedAt: Date | string | null | undefined,
): LinkPromptState {
  const matches = completedMatches ?? 0;
  const accountLinked = providers.some((p) => p !== AuthType.GUEST);

  return {
    completedMatches: matches,
    accountLinked,
    showLinkPrompt:
      !accountLinked &&
      matches >= GUEST_LINK_PROMPT_MATCHES &&
      linkPromptDismissedAt == null,
  };
}
