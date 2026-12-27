import { columns, header, inPlace, lockedCard, row, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/**
 * /profile: a person's own way in (password, two-step sign-in, till PIN, devices), so nothing can be
 * left out. The windows opened from it keep their look.
 */
export const profileParts: PageParts = {
  header: header(),
  language: lockedCard('profile.language.title'),
  password: lockedCard('profile.password.title', {
    current_password: { label: 'profile.password.current', help: true },
    password: { label: 'auth.field.newPassword', help: true },
    password_confirmation: { label: 'auth.field.confirmNewPassword', help: true },
    submit: inPlace('profile.password.submit'),
  }),
  two_factor: lockedCard('profile.twoFactor.title', {
    new_codes: 'profile.twoFactor.newCodes',
    turn_off: 'profile.twoFactor.turnOff',
    set_up: inPlace('profile.twoFactor.setUp'),
  }),
  // One of `set` and `change` shows.
  till_pin: lockedCard('profile.pin.title', {
    change: 'profile.pin.change',
    set: 'profile.pin.setPin',
    remove: 'profile.pin.remove',
  }),
  devices: lockedCard('profile.devices.title', { revoke: inPlace('profile.devices.revoke') }),
  // The page numbers belong to it.
  activity: lockedCard('profile.activity.title', columns({
    when: 'profile.activity.when',
    result: 'profile.activity.result',
    via: 'profile.activity.via',
    ip: 'profile.activity.ip',
  })),
}

/** Two cards side by side; the devices have an empty place beside them. */
export const profileLayout: PageLayout = {
  rows: [row('tablet', [50, 'language'], [50, 'password']), row('tablet', [50, 'two_factor'], [50, 'till_pin']), row('tablet', [50, 'devices'], [50])],
}
