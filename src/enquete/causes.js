// SPOILERS. What can be wrong in the plant, and what people say about it. If you want to play, do not read on.
//
// A cause belongs to a place and is one of the ways in HOW. The thing it leaves on the floor (`clue`) can also stand
// there in a game where it is harmless: only a count, a stopwatch or a scale tells the two apart. So `look` must not
// say which it is, and `innocent` is what somebody says when it is harmless.
const DAY = 86400;

/** What can go wrong at a place, in the words of the accusation. Some of them are never true. */
export const HOW = {
  gone: "Something leaves the store, and nobody books it",
  more: "Each piece uses more than the recipe says",
  slow: "The line works slower than the standard",
  place: "The goods are there, but not where the system looks",
  fewer: "A delivery was smaller than the paper said",
  late: "Work is done, but booked too late",
  plan: "The plan is wrong, and the floor is right",
};

/** At five in the morning of every working day from `day` on, before the first shift. */
const eachDay = (day, m, q) =>
  Array.from({ length: 28 - day }, (_, k) => day + k)
    .filter((d) => d % 7 < 5)
    .map((d) => ({ t: (d + 5 / 24) * DAY, m, q }));

// The lines that a cause can stop, in the order of the flow. Both kinds of packing count as one.
const PACKING = [[2, 3]];
const FROM_FILLING = [[1], ...PACKING];
const ALL = [[0], ...FROM_FILLING];

export const CAUSES = [
  {
    key: "dose",
    place: "line:1",
    stops: FROM_FILLING,
    how: "more",
    clue: "note",
    look: "A yellow note on the hood of the filler, in blue ink: “A little extra. For the patients. ♥”",
    who: "bruno",
    guilty: "The vials? They are beautiful. Nobody should get a sad vial. Sabine agrees.",
    innocent:
      "The note? That is about the biscuits in my locker. For the patients who wait at the gate. The filler has a seal, I cannot touch the dose.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(3, 10), 1.25 + 0.05 * whole(0, 4)];
      return {
        day,
        hidden: { doses: [2, 8].map((m) => ({ line: 1, m, factor, from: day * DAY })) },
        size: `${Math.round(100 * (factor - 1))}% too much in every vial`,
      };
    },
    truth:
      "Bruno turned the dose up. He wanted to give the patients a little extra. The recipe says 0.5 g per vial, and the system took 0.5 g out of its books.",
    lesson:
      "A line that uses more than its recipe empties the store before it, while its own output looks perfect. You find it by weighing, not by counting packs.",
    sap: "Compare target and actual consumption of the process order. Materials that are backflushed never show such a difference by themselves.",
  },
  {
    key: "cat",
    place: "line:1",
    stops: PACKING,
    how: "slow",
    clue: "cat",
    look: "A grey cat, asleep on the filler. The hood is warm there. It opens one eye, finds you boring, and closes it.",
    who: "bruno",
    guilty: "Shhh. She only sleeps when the hood does not shake.",
    innocent:
      "The cat? She sleeps through anything. Yesterday I ran the filler flat out, and she snored louder than Sabine.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(2, 9), 0.44 + 0.02 * whole(0, 5)];
      return {
        day,
        hidden: { paces: [{ line: 1, factor, from: day * DAY }] },
        size: `${Math.round(100 * factor)}% of its normal speed`,
      };
    },
    truth:
      "Bruno turned the filler down so that the cat could sleep. The machine looked busy all day, and it was.",
    lesson:
      "A busy line is not the same as a fast one. The plan trusts the standard speed, so nothing warns you until the next line runs dry.",
    sap: "Confirm the real machine hours and compare them with the standard values of the recipe. The planned capacity uses the standard values.",
  },
  {
    key: "radio",
    place: "line:0",
    stops: FROM_FILLING,
    how: "slow",
    clue: "radio",
    look: "An old radio next to the columns. It plays a quiz show, very softly.",
    who: "ilse",
    guilty:
      "The pump and the quiz do not go together. One of them has to whisper. I am in the semi-final, you know.",
    innocent:
      "The radio? I only see the lips move, so to speak. The pump is far too loud for it. I listen in the break.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 7), 0.48 + 0.03 * whole(0, 4)];
      return {
        day,
        hidden: { paces: [{ line: 0, factor, from: day * DAY }] },
        size: `${Math.round(100 * factor)}% of its normal speed`,
      };
    },
    truth:
      "Ilse turned the pump down to hear the quiz on the radio. Every batch took much longer, two steps before the customer.",
    lesson:
      "The further upstream a loss begins, the later you see it. The stores in between hide it until they are empty.",
    sap: "Confirm the real hours of each phase. If they are always longer than the standard values, correct the master recipe or the habit.",
  },
  {
    key: "tape",
    place: "line:2",
    stops: PACKING,
    how: "more",
    clue: "torn",
    look: "A heap of torn cartons and a roll of tape beside the packing line.",
    who: "tomek",
    guilty: "The new cartons are thin. I do not want a phone call. My packs do not tear.",
    innocent:
      "That heap? Old samples from the supplier, from before your time. They were never in stock. I keep meaning to throw them out.",
    draw: ({ whole }) => {
      const day = whole(1, 6);
      return {
        day,
        hidden: { doses: [5, 10].map((m) => ({ line: 2, m, factor: 2, from: day * DAY })) },
        size: "2 cartons for every pack",
      };
    },
    truth: "The new cartons tore, so Tomek put every pack into two of them. The system counted one.",
    lesson:
      "People repair a quality problem on the spot, and a stock problem appears somewhere else. The repair is sensible. The silence is not.",
    sap: "Book the extra consumption on the process order (movement 261) and report the cartons to quality. Then MRP orders enough of them.",
  },
  {
    key: "carpet",
    place: "store:5",
    stops: PACKING,
    how: "gone",
    clue: "carpet",
    look: "Flat cartons on the floor, laid out like a carpet. The ones in the middle are wet and have footprints.",
    who: "magda",
    guilty:
      "The floor is wet in the morning, and people have feet. I put down fresh ones every day. It looks clean, no?",
    innocent:
      "The carpet is made of rubbish. Every carton in it was booked as scrap before it touched the floor. I am not an animal.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 5), 10 * whole(7, 13)];
      return { day, hidden: { losses: eachDay(day, 5, q) }, size: `${q} cartons every working day` };
    },
    truth:
      "Magda covered the wet floor with fresh cartons every morning. Good cartons, straight from the store, and no booking.",
    lesson:
      "A small loss that repeats is worse than a large one that happens once, because safety stock only covers it for a few days.",
    sap: "Book such a withdrawal on a cost center (movement 201). A count of the store (MI01, MI04, MI07) shows what was never booked.",
  },
  {
    key: "garden",
    place: "store:4",
    stops: FROM_FILLING,
    how: "gone",
    clue: "garden",
    look: "Trays of glass vials with a little earth in them. In every vial, a tomato plant.",
    who: "magda",
    guilty:
      "The whole street wants tomatoes this year. Glass is best, you see the roots. You should take a tray home.",
    innocent:
      "My tomatoes live in broken glass. Vials with a chip, all booked out as scrap. I have the papers, do you want the papers?",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 5), 50 * whole(10, 16)];
      return { day, hidden: { losses: eachDay(day, 4, q) }, size: `${q} empty vials every working day` };
    },
    truth: "Magda grew tomato plants for the whole street, in new vials from the store.",
    lesson:
      "The system had enough vials, so it ordered none. A wrong stock figure does its damage through the order that is never placed.",
    sap: "Count the store (MI01, MI04, MI07). The difference is posted as a loss, and the next MRP run orders what is really missing.",
  },
  {
    key: "label",
    place: "store:3",
    stops: ALL,
    how: "place",
    clue: "drums",
    look: "Drums with a yellow band stand in a row, each with a crooked label. There is something orange under one of them.",
    who: "magda",
    guilty:
      "The label printer had only yellow this week. A drum is a drum. They are all in the row at the front, very tidy.",
    innocent: "Those drums are empty. They wait for the wash. Yellow is for washing, I invented it myself.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 9), 10 * whole(8, 16)];
      return { day, hidden: { losses: eachDay(day, 3, q) }, size: `a drum with ${q} L every working day` };
    },
    truth:
      "The label printer had run out of orange, so antibiotic broth got a yellow label and went to the wrong row. Purification waited for drums that stood a few metres away.",
    lesson:
      "Stock that nobody can find is the same as no stock. The books were right about the quantity and wrong about the place.",
    sap: "The goods need the right material number and storage location. A transfer posting (movement 311 between locations, 309 between materials) corrects the books.",
  },
  {
    key: "pyramid",
    place: "store:0",
    stops: [],
    how: "place",
    clue: "pyramid",
    look: "A pyramid of antibiotic packs with a ribbon on top. A card says: “Welcome, dear board members.”",
    who: "tomek",
    guilty: "The board comes at the end of the month. It has to grow until then, that is the beauty of it.",
    innocent: "All empty boxes, my friend. You can lift the whole pyramid with one hand. Please do not.",
    draw: ({ whole }) => {
      const [day, q] = [whole(2, 7), 5 * whole(6, 10)];
      return { day, hidden: { losses: eachDay(day, 0, q) }, size: `${q} packs every working day` };
    },
    truth:
      "Tomek built a pyramid of real packs for the visit of the board, and it grew every day. The system still promised those packs to the hospital.",
    lesson:
      "Close to the customer there is no store left to hide a loss. The packs were made on time, and they were late all the same.",
    sap: "Packs that are not free for sale belong in blocked stock (movement 344). Then the availability check does not promise them.",
  },
];

/** What people say when they know nothing about it. Not all of it helps, and some of it blames the wrong one. */
export const PEOPLE = {
  ilse: {
    name: "Ilse, purification",
    at: "line:0",
    says: [
      "I make bulk. What they do with it down there is between them and God.",
      "Batches come out, batches get tested. Ask the ones who shout.",
    ],
  },
  bruno: {
    name: "Bruno, filling",
    at: "line:1",
    says: [
      "If there is bulk and there is glass, I fill. If not, I polish Sabine. She has never been so shiny.",
      "Everybody looks at the filler. Nobody asks how the filler feels.",
    ],
  },
  tomek: {
    name: "Tomek, packing",
    at: "line:2",
    says: [
      "I pack what comes. When nothing comes, I stand here and look guilty. It is a talent.",
      "It is always packing, isn't it? We are the last ones, so we are the late ones.",
    ],
  },
  noor: {
    name: "Noor, hand packing",
    at: "line:3",
    says: [
      "I get the orders the machine does not like. I would look before the machine, not behind it.",
      "I count every pack I make. I cannot count what never reaches me.",
    ],
  },
  magda: {
    name: "Magda, warehouse",
    at: "warehouse",
    says: [
      "My warehouse is in order. If the computer says something else, then the computer should come and look.",
      "Ask filling. When something is missing, ask filling.",
    ],
  },
};
