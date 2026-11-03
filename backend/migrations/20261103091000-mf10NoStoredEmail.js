/**
 * MF10 · No email stored (Authentication #16, Legal #1: name and provider
 * user id only; email is never stored or shown).
 * - Deletes `userAuthProviders` rows of the retired email sign-in
 *   (`authType: 4`): their `authId` is an email address and `metaData` holds a
 *   password hash. The email login routes are gone, so these rows cannot sign
 *   in anyway.
 * - Unsets `email`, `metaData.email`, `metaData.email_verified` and
 *   `metaData.is_private_email` on every other provider row and `email` on
 *   `users` (left by older builds, if any).
 * `up` can run twice (a second run changes nothing). `down` does nothing: the
 * removed emails are not kept anywhere, by design.
 * Dev DB dry run 2026-11-03: 1 email row (an inactive account with no other
 * sign-in), 0 other stored emails.
 */
const PROVIDERS = 'userAuthProviders';
const USERS = 'users';
const EMAIL_AUTH_TYPE = 4;

module.exports = {
  async up(db) {
    await db.collection(PROVIDERS).deleteMany({ authType: EMAIL_AUTH_TYPE });
    await db.collection(PROVIDERS).updateMany(
      {
        $or: [
          { email: { $exists: true } },
          { 'metaData.email': { $exists: true } },
          { 'metaData.email_verified': { $exists: true } },
          { 'metaData.is_private_email': { $exists: true } },
        ],
      },
      {
        $unset: {
          email: '',
          'metaData.email': '',
          'metaData.email_verified': '',
          'metaData.is_private_email': '',
        },
      },
    );
    await db
      .collection(USERS)
      .updateMany({ email: { $exists: true } }, { $unset: { email: '' } });
  },

  async down() {
    // Nothing to restore: stored emails are removed by design.
  },
};
