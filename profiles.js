// One entry per household. Open the page with ?p=<id>, e.g. index.html?p=buddy
//
// time       start time (24-hour), when the start flag goes up
// classFlag  numeral pennant(s) hoisted at the warning signal (1-8), e.g. 5 or [5, 1]
// startFlag  pennant(s) hoisted at the start, or null for none
// names      used wherever a prompt says {names}
// prompts    spoken reminders. `at` is seconds relative to the start
//            (-600 = ten minutes before, 0 = at the start). A recording at
//            audio/<id>/t<at>.wav (e.g. audio/buddy/t-600.wav) is played if it
//            exists; otherwise the device's built-in voice reads the text.
//            Make the recordings with record.html?p=<id>.
//            'default' uses DEFAULT_PROMPTS below.
//
// Anyone can also make a page without editing this file: open setup.html.
window.PROFILES = {
  sahali: {
    title: "Sahali's Start",
    time: '08:10',
    classFlag: 5,
    startFlag: 6,
    names: 'Sahali',
    prompts: [],
  },

  // Byron (grade 5) and Kira (grade 1). Both class pennants go up at the
  // warning; at the start their next grades (6 and 2) go up.
  'byron-kira': {
    title: 'Byron & Kira\'s Start',
    time: '07:25',
    classFlag: [5, 1],
    startFlag: [6, 2],
    names: 'Byron and Kira',
    prompts: 'default',
  },
};

// Old addresses that should keep working
window.PROFILE_ALIASES = { buddy: 'byron-kira' };

// Used by profiles with prompts: 'default' and by every page made with setup.html
window.DEFAULT_PROMPTS = [
  { at: -900, text: 'Fifteen minutes, {names}! Get dressed and finish breakfast.' },
  { at: -600, text: 'Ten minutes! Brush your teeth and put your shoes on.' },
  { at: -300, text: 'Five minutes! The warning flag is up. Backpacks and lunches by the door.' },
  { at: -240, text: 'Four minutes! Blue Square is up. Jackets on.' },
  { at: -120, text: 'Two minutes! Last call: bathroom, water bottles, anything you forgot.' },
  { at:  -60, text: 'One minute! Blue Square is down. Line up at the door.' },
  { at:    0, text: "That's the start! Out the door, {names}. Have a great day!" },
];
