const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const org = { legal_name: 'Sample Food Bank', org_type: '501c3', ein: '123456789', website: 'https://food.example.org', city: 'Oakland', state: 'CA', mission: 'Free groceries for families.', size: '1-5' };
export const person = { name: 'Dana Example', title: 'Operations manager', phone: '510-555-0100', has_authority: 'yes' };
export const project = { title: 'Donor dashboard', type: 'analytics', objective: 'See donations in one place.', success: 'Monthly numbers without a spreadsheet.', start_date: day(-28), end_date: day(56), sensitive_data: 'Donor names' };
export { day };
const year = new Date().getFullYear();
export const teen = { name: 'Riley Example', birth_date: `${year - 16}-01-01`, school: 'Example High School', grade: 'hs11', skills: 'Python', causes: 'Food security', hours_per_week: '5' };
export const adult = { ...teen, name: 'Avery Example', birth_date: `${year - 21}-01-01`, school: 'Example College', grade: 'c3' };
export const pdf = (name = 'letter.pdf', size = 2000) => new File([Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(size, 65)])], name);
