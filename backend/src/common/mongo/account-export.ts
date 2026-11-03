/**
 * SET-14 data export (Legal Rule 2): the most rows one section of the file
 * holds. Each module's export hook returns one row more, so the file can say
 * the section was cut.
 */
export const EXPORT_SECTION_LIMIT = 20_000;
