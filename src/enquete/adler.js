// SPOILERS. The story that runs through six cases: old postings under the login of J. Adler. If you want to play, do
// not read on.
//
// After each solved case the player decides what goes into the report. That changes the next evening and what people
// still say, and each report brings one old posting to light. Who typed a posting can be worked out from the hour,
// the roster on the wall and the way people talk. The game only confirms three right names at a time, so guessing
// does not help much. What the player reported and worked out decides the ending.
import { HOW, PEOPLE } from "./causes.js";

export const CASES = 6; // one page each
export const nameOf = (who) => (who === "voss" ? "Dr. Voss" : PEOPLE[who].name.split(",")[0]);

/** Who can have typed a posting, for the list. */
export const WRITERS = [
  ...Object.keys(PEOPLE).map((who) => [who, nameOf(who)]),
  ["voss", "Dr. Voss, from the hospital"],
  ["adler", "J. Adler, somebody I have not met"],
];

/** Last year's roster: who was in the plant when. */
export const ROSTER = [
  ["Ilse", "Mon to Thu", "06:00 to 14:00"],
  ["Bruno", "Mon to Fri", "14:00 to 22:00"],
  ["Tomek", "Mon to Wed", "06:00 to 14:00"],
  ["Tomek", "Thu and Fri", "14:00 to 22:00"],
  ["Noor", "Mon to Wed", "14:00 to 22:00"],
  ["Noor", "Thu and Fri", "06:00 to 14:00"],
  ["Magda", "Mon to Fri", "05:00 to 13:00"],
];

export const PAGES = [
  {
    who: "magda",
    when: "Tuesday, 05:41",
    at: "Your desk",
    move: "702 · Count difference, stock down",
    what: "300 empty vials",
    text: "The computer should have come and looked. It did not. So I did.",
    scrap: ["Personnel file", "ADLER, J. Planner. Holidays taken: 0. Sick days: 0. Photo: to follow."],
  },
  {
    who: "bruno",
    when: "Wednesday, 19:20",
    at: "Your desk",
    move: "261 · Used by an order",
    what: "85 g of antibiotic bulk",
    text: "She ran dry again and did not complain once. Not her fault. She is a lady.",
    scrap: ["Canteen, monthly bill", "ADLER, J.: 22 × fish. No side dishes, no cutlery, no complaints."],
  },
  {
    who: "noor",
    when: "Friday, 10:32",
    at: "Your desk",
    move: "701 · Count difference, stock up",
    what: "1,437 cartons",
    text: "Counted one by one. Not 1,440. I can only count what reaches me.",
    scrap: [
      "Memo from the board, two years old",
      "The operator who reported 1,200 missing packs has been moved from the packing machine to hand packing. The figures have been excellent ever since. We consider the matter closed.",
    ],
  },
  {
    who: "tomek",
    when: "Thursday, 21:47",
    at: "Your desk",
    move: "344 · To blocked stock",
    what: "120 antibiotic packs",
    text: "Somebody has to look guilty, so let it be the figure. We are the last ones, so we are the late ones.",
    scrap: [
      "Delivery note of the glass supplier",
      "4 pallets of vials. 1 passenger, grey, not ordered. Accepted by the warehouse, against signature.",
    ],
  },
  {
    who: "ilse",
    when: "Monday, 11:05",
    at: "Your desk",
    move: "551 · Scrap",
    what: "160 L of antibiotic broth",
    text: "160 litres. Is that your final answer? Yes. That is my final answer.",
    scrap: [
      "Request for a login",
      "Name: J. Adler. Department: planning. Place of work: filling, upstairs, where it is warm. Signed with a smudge.",
    ],
  },
  {
    who: "voss",
    when: "Sunday, 09:15",
    at: "Customer portal",
    move: "653 · Return from a customer",
    what: "40 antibiotic packs",
    text: "There were 40 too many on the truck. I counted twice.",
    scrap: [
      "A draft, never sent",
      "“Dear planner, I have written to you for two years. You always answer, you are always polite, and you never have the same handwriting. I will go on writing until somebody there tells me why.”",
    ],
  },
];

/** What a report can say. */
export const WAYS = {
  name: ["Name the person", "The board likes a name. You get one check more next time."],
  system: [
    "Change how the work is done",
    "No name in the report, but a change that has to fit. It needs a proof in your notebook, and explaining it takes one check of your next evening.",
  ],
  quiet: [
    "Correct the figure, and say nothing",
    "One posting, late at night. Nobody asks, and nothing changes.",
  ],
};
/** The changes to choose from: [what it says, what it catches]. */
export const MEASURES = {
  count: ["Count the stores every week, and book everything that is taken out", "gone"],
  weigh: ["Book what the line really used, and not what the recipe says", "more"],
  time: ["Write down the real hours, and compare them with the standard", "slow"],
  locate: ["Give every place where goods stand a place in the system", "place"],
  gate: ["Count at the gate, and book what was counted", "fewer"],
  counter: ["Compare every confirmation with the counter on the line", "over"],
};

const NAMED = {
  ilse: "Ilse read the report twice, switched off the radio and has not said a word since. It is very quiet in purification. It is not a good quiet.",
  bruno:
    "Bruno polished the filler until midnight. In the morning there was a line through your name on the birthday list.",
  tomek:
    "Tomek signed the warning with a very round signature. The jokes have stopped. You had not noticed how many there were.",
  noor: "Noor nodded, as if this had happened before.",
  magda: "Magda handed you the keys of the warehouse, one by one. “Then you count it.”",
};
const TRUSTED = {
  ilse: "Ilse asked where the name was. You said there was none. “Then I have something for you,” said Ilse. “Next time.”",
  bruno:
    "Bruno read the change aloud to the filler. It hummed. From now on he comes to you before you have to ask.",
  tomek:
    "Tomek waited all day for the bad part of the report. There was none. “My friend,” said Tomek, and this time it sounded different.",
  noor: "Noor read it to the end, and then read it again. “It says what happened, and not who,” said Noor. “That is new here.”",
  magda:
    "Magda put the new rule on the warehouse door herself, a little crooked, and offered you a chair. There had been no chair before.",
};

/** What comes of a report, as text: `isFit` says whether the change catches what happened. */
export function outcome({ way, who, how, isFit }) {
  if (way === "name") {
    return `${NAMED[who]} The board congratulates you and gives you more time for the next case.`;
  }
  if (way === "quiet") {
    return "The figure is right again. The reason is still there, so it will be wrong again. The computer never asked who you are. The posting is in the Adler file, right under the others.";
  }
  const right = Object.values(MEASURES).find(([, one]) => one === how)[0];
  return isFit
    ? `The change fits: it shows this kind of gap on the day it begins. ${TRUSTED[who]}`
    : `Nobody was blamed, and nobody was helped. This change does not show what happened here: ${HOW[how].toLowerCase()}. What would have shown it: “${right}”.`;
}

export const freshSaga = (ends = []) => ({
  reports: [],
  said: {},
  sure: [],
  who: "",
  why: "",
  end: null,
  last: null,
  ends,
});

const named = ({ reports }) => new Set(reports.filter(({ way }) => way === "name").map(({ who }) => who));
export const isOver = ({ reports }) => reports.length >= CASES;
/** Somebody you have named tears out what they wrote, unless you had already worked it out. */
export const isTorn = (saga, k) => !saga.sure.includes(k) && named(saga).has(PAGES[k].who);

/** What the reports so far change about the next evening: { more, silent, open }. */
export function moodOf(saga) {
  const { reports, end } = saga;
  if (end) {
    return { more: 0, silent: [], open: [] };
  }
  const silent = [...named(saga)];
  const last = reports.at(-1)?.way;
  return {
    more: last === "name" ? 1 : last === "system" ? -1 : 0,
    silent,
    open: [...new Set(reports.filter(({ isFit }) => isFit).map(({ who }) => who))].filter(
      (who) => !silent.includes(who),
    ),
  };
}
const SILENCE = [
  "“I say nothing. Last time it stood in a report.”",
  "“Is that a question, or is it already the answer?”",
  "“Ask the board. They know everything about me.”",
];
export const silenceOf = (who) => SILENCE[who.length % SILENCE.length].slice(1, -1);

/** The names the player gave, checked three at a time: a new saga. */
export function compare(saga) {
  const open = PAGES.map((_, k) => k).filter((k) => k < saga.reports.length && !saga.sure.includes(k));
  const right = open.filter((k) => saga.said[k] === PAGES[k].who);
  const isRest = isOver(saga) && right.length === open.length;
  return right.length >= 3 || (isRest && right.length)
    ? { ...saga, sure: [...saga.sure, ...right].sort((a, b) => a - b) }
    : saga;
}

export const LAST = {
  who: [
    ["left", "The planner before you, who left in a hurry"],
    ["one", "One person of the crew, all alone"],
    ["many", "Several people, who shared one login"],
    ["voss", "Dr. Voss, who used to work here"],
    ["board", "Somebody from the board, who likes clean figures"],
  ],
  why: [
    ["theft", "To hide that somebody was stealing medicine"],
    ["bonus", "To reach the targets, for the bonus"],
    ["hospital", "So that the hospital would not notice what was missing"],
    ["fear", "Because the last one who reported a gap was punished for it"],
  ],
};

const count = ({ reports }, test) => reports.filter(test).length;
export const tally = (saga) => ({
  name: count(saga, ({ way }) => way === "name"),
  quiet: count(saga, ({ way }) => way === "quiet"),
  fit: count(saga, ({ isFit }) => isFit),
});

/** Which ending a finished file has. */
export function endingOf(saga) {
  const { name, quiet, fit } = tally(saga);
  const knows = saga.who === "many" && saga.why === "fear";
  return knows && saga.sure.length === CASES && !name && quiet <= 1 && fit >= 3
    ? "table"
    : quiet >= 3
      ? "desk"
      : name >= 3
        ? "clean"
        : knows
          ? "silence"
          : fit >= 3
            ? "books"
            : "ordinary";
}

/** The endings: title and paragraphs. `lesson` is what a planner takes home from it. */
export const ENDINGS = {
  table: {
    title: "The chair in filling, upstairs",
    text: [
      "On Friday evening somebody has put a table next to the filler. Ilse has brought the radio, switched off. Magda has brought chairs, and there is one for you. The last one is for Dr. Voss, who came with the empty truck and is counting the biscuits.",
      "“It began when I found 1,200 packs that did not exist,” says Noor. “I reported it. Two weeks later I was packing by hand. After that nobody reported anything. But the figures were still wrong, and the hospital still needed the packs. So we put them right ourselves, one here, one there. All of us, with one login.”",
      "“It needed a name,” says Bruno, and looks up. On the hood of the filler, where it is warm, lies the planner of the last two years. No holidays, no sick days, fish every day. Somebody has written on the little collar: J. ADLER.",
      "“And you?” asks Dr. Voss. “I thought, if I write long enough, one day somebody will answer who wants to know why.” Then the login is still open, on the screen, and everybody looks at you.",
    ],
    choices: {
      close: [
        "Close the login",
        "You close it. From now on everybody books under their own name, and on Fridays you count one store together, with biscuits. In the first month the system shows more gaps than ever before. Nobody is alarmed. They had always been there. Adler keeps the place on the filler, as an adviser.",
      ],
      keep: [
        "Leave it open, just in case",
        "You leave it open. Nobody says anything. In spring there is a new board, and somebody is moved to hand packing. That night, at your desk, the screen says: Welcome back, J. Adler. It is a good hiding place. It was never a solution.",
      ],
    },
    lesson:
      "People do not falsify records because they do not care. They do it when the truth costs them more than the lie. A plant where bad news is safe has more reported gaps, and fewer late patients. That is also why every posting must belong to one person: not to find the guilty, but to be able to ask.",
  },
  desk: {
    title: "Welcome back, J. Adler",
    text: [
      "It is late, and the figures are right. They are right every morning now, because you put them right every night. You know the movement types by heart.",
      "On Monday a new planner is introduced to you. Young, friendly, a little lost. “Who had the desk before me?” Everybody looks at their shoes. You look at yours.",
      "In the drawer lies a file with old postings. The last ones are in your words.",
    ],
    lesson:
      "A corrected figure without a reason is only a quieter gap. The next one who looks for the cause finds clean books and nobody to ask.",
  },
  clean: {
    title: "A clean file",
    text: [
      "The board shakes your hand. Every gap has a name now, and next to every name there is a date.",
      "In the weeks after that nobody reports a gap. The curve on the wall is as flat as the sea on a postcard. The board has it framed.",
      "In the same month the hospital is short of packs four times. You ask everybody. Everybody says that all is in order. They say it very politely.",
    ],
    lesson:
      "Naming people stops the reports, not the gaps. When the number of reported problems falls to zero, ask first if people still dare to report.",
  },
  silence: {
    title: "You know. Nobody says a word.",
    text: [
      "You put it on the table: one login, several hands, and a memo from the board that taught everybody to keep quiet. You are right. You can see it in the way they do not look at you.",
      "“Interesting,” says Magda. “Who told you?” Nobody has. That is the trouble. You worked it out alone, and alone you stay with it.",
      "When you leave, somebody has fed the cat. You never find out who.",
    ],
    lesson:
      "Finding the truth and being told the truth are two different things. The second one is earned, case by case, by what you do with the first.",
  },
  books: {
    title: "Open books, closed drawer",
    text: [
      "The changes work. The gaps are found on the day they begin, by the people who stand next to them, and they tell you. Some of them even sound proud.",
      "But the old file bothers you. Your idea about J. Adler was read aloud at lunch, and it was the best laugh since the pyramid. “No,” said Noor and wiped an eye. “But you may ask again.”",
      "You put the file back into the drawer. The login is still open.",
    ],
    lesson:
      "Good routines catch the next gap. Why people hid the old ones is another question, and as long as it is open, they may do it again.",
  },
  ordinary: {
    title: "An ordinary plant",
    text: [
      "Some gaps have a name, some have a rule, some have only been painted over. It is a plant like many others. Most days it works.",
      "You close the file on J. Adler with a theory, and nobody says that it is wrong. Nobody says anything at all, really. You notice it on the way to the bus.",
    ],
    lesson:
      "People watch what you do with the first bad news, and with the second, and then they decide what to tell you. A bit of everything teaches them to wait and see.",
  },
};

/** What lies on the desk at the beginning of each evening of the story. */
const DESK = [
  "Your first week. You switch on the computer at the desk, and it says: “Welcome back, J. Adler.” That was the planner before you, people say, and look at their shoes. Nobody remembers when Adler left.",
  "In the drawer you found one old posting by J. Adler. It has a time and a comment, and it does not sound like a planner. Last year’s roster still hangs on the wall.",
  "Two postings now. You have asked in the canteen what Adler was like. “Quiet,” somebody said. “Always there,” said somebody else. They did not look at each other.",
  "Three postings by Adler. You lay them next to each other. It is the same login. You are no longer sure about the rest.",
  "The archive called. There was no farewell party for J. Adler, no parcel tape on a box, no forgotten cup. Only an open login.",
  "Somebody has watered the plant on your desk. Under the pot there is a note: “Do you really want to know?” No name.",
  "Six postings, that is all of it. You can close the file on J. Adler now. How, is up to you.",
];
export function deskText(saga) {
  const { reports, end } = saga;
  if (end) {
    return "";
  }
  const { silent, open } = moodOf(saga);
  const names = (list) =>
    list
      .map(nameOf)
      .join(" and ")
      .replaceAll(/ and (?=.* and )/g, ", ");
  return [
    DESK[Math.min(reports.length, CASES)],
    silent.length && `${names(silent)} will not talk to you any more.`,
    open.length && `${names(open)} will talk to you tonight, and it costs you no check.`,
  ]
    .filter(Boolean)
    .join(" ");
}
