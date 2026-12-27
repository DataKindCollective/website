const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const org = { legal_name: 'Sample Food Bank', org_type: '501c3', ein: '123456789', website: 'https://food.example.org', city: 'Oakland', state: 'CA', mission: 'Free groceries for families.', size: '1-5' };
export const person = { name: 'Dana Example', title: 'Operations manager', phone: '510-555-0100', has_authority: 'yes' };
export const project = { title: 'Donor dashboard', type: 'analytics', objective: 'See donations in one place.', success: 'Monthly numbers without a spreadsheet.', start_date: day(-28), end_date: day(56), sensitive_data: 'Donor names' };
export { day };
