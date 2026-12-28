/** Post dates have no time zone, so show them in UTC to keep the day as written. */
export const postDate = (date: Date) => date.toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
