// Organization facts used across the site. Source: Articles of Incorporation and IRS determination letter.
export const site = {
  name: 'DataKindCollective',
  legalName: 'Data Kind Collective',
  ein: '33-1406124',
  taxStatus: '501(c)(3) public charity',
  region: 'San Francisco Bay Area',
  tagline: 'Students putting data, technology and AI to work for good.',
  mission:
    'DataKindCollective helps nonprofits run more effectively with data, technology and AI by pairing them with high school and college students, guided by industry mentors.',
  // Public contact email, in Google Workspace. The portal also sends its emails from it.
  // Never put a personal address here. Set this to '' to hide the email everywhere.
  contactEmail: (import.meta.env.PUBLIC_CONTACT_EMAIL || 'hello@datakindcollective.com') as string,
  nav: [
    { href: '/students/', label: 'Students' },
    { href: '/mentors/', label: 'Mentors' },
    { href: '/nonprofits/', label: 'Nonprofits' },
    { href: '/impact/', label: 'Impact' },
    { href: '/blog/', label: 'Blog' },
    { href: '/about/', label: 'About' },
  ],
};
