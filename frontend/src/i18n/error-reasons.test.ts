import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from './api-errors'
import { resetAdminLocale, setAdminLocale } from './runtime'

/**
 * Module audit 16, AP-02: a code sent with several messages names its rule in `details.reason`;
 * Bangla shows that rule's text (`errors.<CODE>.<reason>`), else the code's own text.
 */
describe('error texts by details.reason (AP-02)', () => {
  const escalation = (reason: string | undefined, message: string) =>
    new ApiError(422, 'PRIVILEGE_ESCALATION', message, reason === undefined ? {} : { reason })

  it('Bangla names the rule that refused it', async () => {
    try {
      await setAdminLocale('bn')
      expect(errorMessage(escalation('branches', 'You cannot assign branches you cannot access.'))).toBe('যে শাখায় আপনার প্রবেশাধিকার নেই, সেই শাখা কাউকে দেওয়া যায় না।')
      expect(errorMessage(escalation('branch_roles', 'You cannot assign roles in a branch you cannot access.'))).toBe('যে শাখায় আপনার প্রবেশাধিকার নেই, সেখানে কাউকে রোল দেওয়া যায় না।')
      expect(errorMessage(escalation('platform_admin', 'Platform administrators can only be managed by platform administrators.'))).toBe('প্ল্যাটফর্ম অ্যাডমিনদের শুধু প্ল্যাটফর্ম অ্যাডমিনরাই পরিচালনা করতে পারেন।')
      expect(errorMessage(escalation('permissions', 'You cannot grant permissions you do not have yourself.'))).toBe('নিজের নেই এমন অনুমতি অন্যকে দেওয়া যায় না।')
      expect(errorMessage(new ApiError(422, 'SMS_UNAVAILABLE', 'Switch SMS on and finish the gateway settings first.', { reason: 'not_configured' }))).toBe('আগে SMS চালু করে গেটওয়ের সেটিংস সম্পূর্ণ করুন।')

      // No reason, or one without its own text: the code's text, as before.
      expect(errorMessage(escalation(undefined, 'x'))).toBe('নিজের নেই এমন অনুমতি অন্যকে দেওয়া যায় না।')
      expect(errorMessage(escalation('something_new', 'x'))).toBe('নিজের নেই এমন অনুমতি অন্যকে দেওয়া যায় না।')
      expect(errorMessage(new ApiError(422, 'SMS_UNAVAILABLE', 'Text messages are not available right now.', {}))).toBe('এই মুহূর্তে SMS পাঠানো যাচ্ছে না।')
    } finally {
      resetAdminLocale()
    }
  })

  it('English keeps the server message', async () => {
    try {
      await setAdminLocale('en')
      expect(errorMessage(escalation('branches', 'You cannot assign branches you cannot access.'))).toBe('You cannot assign branches you cannot access.')
    } finally {
      resetAdminLocale()
    }
  })
})
