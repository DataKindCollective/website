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
  ['finance', 'Finance'], ['analytics', 'Data, dashboards or analytics'], ['automation', 'Automation or AI'], ['other', 'Something else'],
] as const;
