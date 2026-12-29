(function (GM) {
  'use strict';

  GM.data = GM.data || {};

  const SVG_ICONS = {
    star: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21 7 14.2 2 9.3l6.9-1L12 2Z"/></svg>',
    heart: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8L12 22l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>',
    target: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>',
    chart: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/></svg>',
    eye: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
    building: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect width="16" height="18" x="4" y="3" rx="1"/><path d="M9 8h1M14 8h1M9 12h1M14 12h1M10 21v-4h4v4"/></svg>',
    user: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    home: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1v-10.5Z"/></svg>',
    mail: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
    users: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    clipboard: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/></svg>',
    activity: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>',
    shield: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>',
    trophy: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
    search: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    briefcase: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
    repeat: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>',
    inbox: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M22 12h-6l-2 3H10L8 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/></svg>',
    calendar: '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>'
  };

  const NAV_ITEMS = [
    { id: 'home', label: 'Home', icon: SVG_ICONS.home },
    { id: 'inbox', label: 'Inbox', badge: 'inbox', icon: SVG_ICONS.inbox },
    { id: 'calendar', label: 'Calendar', icon: SVG_ICONS.calendar },
    { id: 'socials', label: 'Social', badge: 'unread', icon: SVG_ICONS.mail },
    { id: 'squad', label: 'Squad & G League', icon: SVG_ICONS.users },
    { id: 'tactics', label: 'Tactics', icon: SVG_ICONS.clipboard },
    { id: 'rotation', label: 'Rotation', icon: SVG_ICONS.users },
    { id: 'training', label: 'Training & Med', icon: SVG_ICONS.activity },
    { id: 'promises', label: 'Promises', badge: 'promises', icon: SVG_ICONS.shield },
    { id: 'competitions', label: 'Competitions', icon: SVG_ICONS.trophy },
    { id: 'scouting', label: 'Scouting', icon: SVG_ICONS.search },
    { id: 'draft', label: 'Draft', badge: 'draft', icon: SVG_ICONS.star },
    { id: 'dynamics', label: 'Dynamics', badge: 'concerns', icon: SVG_ICONS.heart },
    { id: 'staff', label: 'Staff', icon: SVG_ICONS.briefcase },
    { id: 'frontoffice', label: 'Front Office & Trades', icon: SVG_ICONS.repeat },
    { id: 'club', label: 'Club & Career', icon: SVG_ICONS.building }
  ];

  // The side menu. Every screen above belongs to exactly one group, and the page title switches between them.
  const NAV_GROUPS = [
    { id: 'home', label: 'Home', note: 'Inbox, social', icon: SVG_ICONS.home, screens: ['home', 'inbox', 'socials'] },
    { id: 'squad', label: 'Roster', note: 'Training, staff', icon: SVG_ICONS.users, screens: ['squad', 'training', 'staff'] },
    { id: 'dynamics', label: 'Locker Room', note: 'Chemistry, leaders, promises', icon: SVG_ICONS.heart, screens: ['dynamics', 'promises'] },
    { id: 'tactics', label: 'Game Plan', note: 'Lineup, scheme, directives', icon: SVG_ICONS.clipboard, screens: ['tactics', 'rotation'] },
    { id: 'season', label: 'Season', note: 'Calendar, competitions', icon: SVG_ICONS.trophy, screens: ['calendar', 'competitions'] },
    { id: 'recruitment', label: 'Front Office', note: 'Scouting, draft, trades', icon: SVG_ICONS.search, screens: ['scouting', 'draft', 'frontoffice'] },
    { id: 'club', label: 'Franchise', note: 'History, legacy, finances', icon: SVG_ICONS.building, screens: ['club'] }
  ];

  Object.assign(GM.data, { SVG_ICONS, NAV_ITEMS, NAV_GROUPS });
})(window.GM = window.GM || {});
