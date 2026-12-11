// One entry per household. Open the page with ?p=<id>, e.g. index.html?p=buddy
//
// time       start time (24-hour), when the start flag goes up
// classFlag  numeral pennant hoisted at the warning signal (1-8)
// startFlag  numeral pennant hoisted at the start (1-8), or null for none
// names      used wherever a prompt says {names}
// prompts    spoken reminders. `at` is seconds relative to the start
//            (-600 = ten minutes before, 0 = at the start). A recording at
//            audio/<id>/t<at>.wav (e.g. audio/buddy/t-600.wav) is played if it
//            exists; otherwise the device's built-in voice reads the text.
//            Make the recordings with record.html?p=<id>.
window.PROFILES = {
  sahali: {
    title: "Sahali's Start",
    time: '08:10',
    classFlag: 5,
    startFlag: 6,
    names: 'Sahali',
    prompts: [],
  },

  // TODO: fill in the real names, start time and grade pennants.
  buddy: {
    title: 'Morning Start',
    time: '08:10',
    classFlag: 5,
    startFlag: 6,
    names: 'kids',
    prompts: [
      { at: -900, text: 'Fifteen minutes, {names}! Get dressed and finish breakfast.' },
      { at: -600, text: 'Ten minutes! Brush your teeth and put your shoes on.' },
      { at: -300, text: 'Five minutes! The class flag is up. Backpacks and lunches by the door.' },
      { at: -240, text: 'Four minutes! Blue Square is up. Jackets on.' },
      { at: -120, text: 'Two minutes! Last call: bathroom, water bottles, anything you forgot.' },
      { at:  -60, text: 'One minute! Blue Square is down. Line up at the door.' },
      { at:    0, text: "That's the start! Out the door, {names}. Have a great day!" },
    ],
  },
};
