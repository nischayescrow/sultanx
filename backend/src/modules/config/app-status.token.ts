/**
 * DI token for `AppStatusService`. The socket service injects it by this
 * token so it never imports the config files (they import Redis, which
 * imports the socket service: a file-level cycle).
 */
export const APP_STATUS = 'APP_STATUS';
