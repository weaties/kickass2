// Builds a profile from the address, so anyone can make a page without editing profiles.js.
//   index.html?kids=Byron-5,Kira-1&t=0725&days=12345&next=none&title=...&voice=0
// kids   comma-separated names, each with its grade after a dash (grades 1-8 have pennants)
// t      start time, 0725 or 7:25 (24-hour)
// days   0=Sun ... 6=Sat; leave out for every day
// next   leave out to fly each kid's next grade at the start; "none" for no start flag
// title  page title; defaults to "<names>'s Start"
// voice  0 to start with voice prompts off
window.MAX_PENNANT = 8;

window.joinNames = names => names.length < 2 ? (names[0] || '')
  : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];

window.parseKids = str => (str || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
  const m = s.match(/^(.*?)\s*[-:]\s*(\d+)$/);
  return m ? { name: m[1].trim(), grade: +m[2] } : { name: s, grade: null };
});

window.normTime = t => {
  const m = String(t || '').match(/^(\d{1,2}):?(\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return m[1].padStart(2, '0') + ':' + m[2];
};

window.customProfile = params => {
  const kids = parseKids(params.get('kids'));
  if (!kids.length) return null;
  const names = joinNames(kids.map(k => k.name));
  const grades = kids.map(k => k.grade).filter(g => g >= 1 && g <= MAX_PENNANT);
  const days = (params.get('days') || '').split('').map(Number).filter(d => d >= 0 && d <= 6);
  return {
    title: params.get('title') || `${names}'s Start`,
    time: normTime(params.get('t')) || '08:00',
    classFlag: grades,
    startFlag: params.get('next') === 'none' ? null : grades.map(g => g + 1),
    names,
    days: days.length ? [...new Set(days)] : null,
    voice: params.get('voice') !== '0',
    prompts: 'default',
    custom: true,
  };
};
