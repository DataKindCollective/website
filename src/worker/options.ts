type Options = readonly (readonly [string, string])[];
export const label = (options: Options, value: string) => options.find(([v]) => v === value)?.[1] ?? value;
export const has = (options: Options, value: string) => options.some(([v]) => v === value);

export const orgTypes = [
  ['501c3', 'Registered 501(c)(3) nonprofit'], ['school', 'School'], ['church', 'Church or faith group'],
  ['community', 'Community group'], ['other', 'Something else'],
] as const;
export const orgSizes = [
  ['volunteers', 'All volunteers'], ['1-5', '1–5 staff'], ['6-20', '6–20 staff'], ['21-100', '21–100 staff'], ['100+', 'More than 100 staff'],
] as const;
export const projectTypes = [
  ['website', 'Website'], ['crm', 'CRM (donors, members or clients)'], ['marketing', 'Marketing'], ['service', 'Customer service'],
  ['finance', 'Finance'], ['analytics', 'Data, dashboards or analytics'], ['automation', 'Automation or AI'], ['research', 'Research using data or AI'], ['other', 'Something else'],
] as const;
/** What describes a volunteer best. See levelOf in student-rules.ts. */
export const grades = [
  ['hs9', 'High school: 9th grade'], ['hs10', 'High school: 10th grade'], ['hs11', 'High school: 11th grade'], ['hs12', 'High school: 12th grade'],
  ['c1', 'College or university: 1st year'], ['c2', 'College or university: 2nd year'], ['c3', 'College or university: 3rd year'], ['c4', 'College or university: 4th year or above'], ['grad', 'Graduate student'],
  ['early', 'Not a student: early in my career'], ['returning', 'Not a student: returning to work after a break'], ['changing', 'Not a student: changing careers or building new skills'],
] as const;
