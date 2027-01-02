// SPOILERS. What can be wrong in the plant, and what people say about it. If you want to play, do not read on.
//
// A cause belongs to a place and is one of the ways in HOW. The thing it leaves on the floor (`clue`) can also stand
// there in a game where it is harmless or means something else: only a count, a stopwatch or a scale tells them apart.
// So `look` must not say which it is, and `innocent` is what somebody says when it is harmless.
const DAY = 86400;

/** What can go wrong at a place, in the words of the accusation. Some of them are never true. */
export const HOW = {
  gone: "Something leaves the store, and nobody books it",
  more: "Each piece uses more than the recipe says",
  slow: "The line works slower than the standard",
  place: "The goods are there, but not where the system looks",
  fewer: "A delivery was smaller than the paper said",
  over: "The line confirms more than it makes",
  late: "Work is done, but booked too late",
  plan: "The plan is wrong, and the floor is right",
};

/** At five in the morning of every working day from `day` on, before the first shift. */
const eachDay = (day, m, q, isElsewhere = false) =>
  Array.from({ length: 28 - day }, (_, k) => day + k)
    .filter((d) => d % 7 < 5)
    .map((d) => ({ t: (d + 5 / 24) * DAY, m, q, isElsewhere }));

// The lines that a cause can stop, in the order of the flow. Both kinds of packing count as one.
const PACKING = [[2, 3]];
const FROM_FILLING = [[1], ...PACKING];
const ALL = [[0], ...FROM_FILLING];

/** The odd things on the floor. Each of them can mean several things, or nothing at all: CAUSES says what. */
export const THINGS = {
  note: {
    who: "bruno",
    look: "A yellow note on the hood of the filler, in blue ink: “A little extra. For the patients. ♥”",
    innocent: [
      "The note? That is about the biscuits in my locker. For the patients who wait at the gate. The filler has a seal, I cannot touch the dose.",
      "That is Sabine’s birthday card. I give her a little extra oil every year. She is a filler, she has simple wishes.",
    ],
  },
  cat: {
    who: "bruno",
    look: "A grey cat, asleep on the filler. The hood is warm there. It opens one eye, finds you boring, and closes it.",
    innocent: [
      "The cat? She sleeps through anything. Yesterday I ran the filler flat out, and she snored louder than Sabine.",
      "She came in with the glass delivery. I asked quality, and quality said that she is not a deviation.",
    ],
  },
  radio: {
    who: "ilse",
    look: "An old radio next to the columns. It plays a quiz show, very softly.",
    innocent: [
      "The radio? I only see the lips move, so to speak. The pump is far too loud for it. I listen in the break.",
      "It only gets one station, and that one only in the lunch break. The rest of the day it is a paperweight.",
    ],
  },
  torn: {
    who: "tomek",
    look: "A heap of torn cartons and a roll of tape beside the packing line.",
    innocent: [
      "That heap? Old samples from the supplier, from before your time. They were never in stock. I keep meaning to throw them out.",
      "The apprentice practised. He tore, he taped, he learned. We booked all of it as training.",
    ],
  },
  carpet: {
    who: "magda",
    look: "Flat cartons on the floor, laid out like a carpet. The ones in the middle are wet and have footprints.",
    innocent: [
      "The carpet is made of rubbish. Every carton in it was booked as scrap before it touched the floor. I am not an animal.",
      "Somebody has to protect the floor when the forklift drips. Old cartons, from the waste press.",
    ],
  },
  garden: {
    who: "magda",
    look: "Trays of glass vials with a little earth in them. In every vial, a tomato plant.",
    innocent: [
      "My tomatoes live in broken glass. Vials with a chip, all booked out as scrap. I have the papers, do you want the papers?",
      "The council gives a prize for the greenest warehouse. Everything in there is waste glass, the jury checks that.",
    ],
  },
  drums: {
    who: "magda",
    look: "Drums with a yellow band stand in a row, each with a crooked label. There is something orange under one of them.",
    innocent: [
      "Those drums are empty. They wait for the wash. Yellow is for washing, I invented it myself.",
      "They belong to the cleaning company. They come on Monday, or on some Monday.",
    ],
  },
  pyramid: {
    who: "tomek",
    look: "A pyramid of antibiotic packs with a ribbon on top. A card says: “Welcome, dear board members.”",
    innocent: [
      "All empty boxes, my friend. You can lift the whole pyramid with one hand. Please do not.",
      "Pictures for the calendar. December, I think. The boxes are dummies from marketing.",
    ],
  },
  suitcase: {
    who: "noor",
    look: "An old suitcase with a strap, next to hand packing. The stickers on it are from places that no longer exist.",
    innocent: [
      "My indoor shoes, and a second pair of indoor shoes. Once you have lost a place, you pack for the next one.",
      "It is empty. I bring it along so that the board thinks that I might leave.",
    ],
  },
  house: {
    who: "tomek",
    look: "A little house of carton, with a roof, a door and a curtain. On the letterbox it says: “No plans, please.”",
    innocent: [
      "The box of the new fridge, my friend. The best thing about that fridge. I have only cut the window.",
      "It is for my daughter’s school. The Middle Ages. All of it from the paper bank, even the knight.",
    ],
  },
  glasses: {
    who: "bruno",
    look: "A row of vials on a small table, filled to different heights, and a spoon. Somebody has written notes under them.",
    innocent: [
      "Water. Eight vials with a crack, and water. I can play “Happy Birthday”, but only up to “dear”.",
      "Sabine hums in B flat. I only wanted to know. They are all from the reject bin, you may look.",
    ],
  },
  goldfish: {
    who: "ilse",
    look: "A goldfish in a round flask, on a stool beside the columns. It looks at you as if you had to answer something.",
    innocent: [
      "He drinks tap water, like all of us. His name is Joker. In the quiz you may use him once.",
      "He is here for my blood pressure. The doctor said cat or fish, and there is a cat already.",
    ],
  },
};

export const CAUSES = [
  {
    key: "dose",
    place: "line:1",
    stops: FROM_FILLING,
    how: "more",
    clue: "note",
    guilty: "The vials? They are beautiful. Nobody should get a sad vial. Sabine agrees.",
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
    guilty: "Shhh. She only sleeps when the hood does not shake.",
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
    guilty:
      "The pump and the quiz do not go together. One of them has to whisper. I am in the semi-final, you know.",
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
    guilty: "The new cartons are thin. I do not want a phone call. My packs do not tear.",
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
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:5",
    stops: PACKING,
    how: "gone",
    clue: "carpet",
    guilty:
      "The floor is wet in the morning, and people have feet. I put down fresh ones every day. It looks clean, no?",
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
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:4",
    stops: FROM_FILLING,
    how: "gone",
    clue: "garden",
    guilty:
      "The whole street wants tomatoes this year. Glass is best, you see the roots. You should take a tray home.",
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
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:3",
    stops: ALL,
    how: "place",
    clue: "drums",
    guilty:
      "The label printer had only yellow this week. A drum is a drum. They are all in the row at the front, very tidy.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 9), 10 * whole(8, 16)];
      return {
        day,
        hidden: { losses: eachDay(day, 3, q, true) },
        size: `a drum with ${q} L every working day`,
      };
    },
    truth:
      "The label printer had run out of orange, so antibiotic broth got a yellow label and went to the wrong row. Purification waited for drums that stood a few metres away.",
    lesson:
      "Stock that nobody can find is the same as no stock. The books were right about the quantity and wrong about the place.",
    sap: "The goods need the right material number and storage location. A transfer posting (movement 311 between locations, 309 between materials) corrects the books.",
  },
  {
    key: "pyramid",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:0",
    stops: [],
    how: "place",
    clue: "pyramid",
    guilty: "The board comes at the end of the month. It has to grow until then, that is the beauty of it.",
    draw: ({ whole }) => {
      const [day, q] = [whole(2, 7), 5 * whole(6, 10)];
      return { day, hidden: { losses: eachDay(day, 0, q, true) }, size: `${q} packs every working day` };
    },
    truth:
      "Tomek built a pyramid of real packs for the visit of the board, and it grew every day. The system still promised those packs to the hospital.",
    lesson:
      "Close to the customer there is no store left to hide a loss. The packs were made on time, and they were late all the same.",
    sap: "Packs that are not free for sale belong in blocked stock (movement 344). Then the availability check does not promise them.",
  },
  // The same things again, and this time they mean something else.
  {
    key: "gate",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:1",
    stops: PACKING,
    how: "gone",
    clue: "note",
    guilty:
      "People come to the gate, and they cough. What should I do, wave? There are so many vials in the buffer.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 8), 20 * whole(10, 20)];
      return { day, hidden: { losses: eachDay(day, 1, q) }, size: `${q} vials every working day` };
    },
    truth:
      "Bruno gave filled vials to people at the gate. He took them from the buffer in front of packing, and nobody booked it.",
    lesson:
      "A buffer between two lines belongs to nobody, so nobody counts it. The line before it looks good, and the line after it gets the blame.",
    sap: "A withdrawal needs a posting, even a kind one (movement 201 on a cost center). A cycle count of the vial buffer (MI01, MI04, MI07) shows the gap.",
  },
  {
    key: "shards",
    place: "store:4",
    stops: FROM_FILLING,
    how: "gone",
    clue: "cat",
    guilty: "She takes a walk at night, over the glass. In the morning I sweep. We do not talk about it.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 5), 50 * whole(10, 16)];
      return { day, hidden: { losses: eachDay(day, 4, q) }, size: `${q} empty vials every night` };
    },
    truth:
      "The cat walked over the pallets with empty vials every night. Bruno swept up the glass and told nobody.",
    lesson:
      "Breakage that nobody reports is worse than breakage. The system sees full shelves and orders nothing.",
    sap: "Scrap has its own posting (movement 551). Then the stock is right, and the reason is in the report.",
  },
  {
    key: "drain",
    place: "line:0",
    stops: ALL,
    how: "more",
    clue: "radio",
    guilty:
      "When a question is hard, I may leave the valve open a moment. The drain is patient. It was the capital of Mongolia.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 6), 1.8 + 0.1 * whole(0, 6)];
      return {
        day,
        hidden: { doses: [3, 9].map((m) => ({ line: 0, m, factor, from: day * DAY })) },
        size: `${Math.round(100 * (factor - 1))}% too much broth for every gram`,
      };
    },
    truth:
      "Ilse listened to the quiz and left a valve open too long. Broth ran into the drain, and the system took only the recipe out of its books.",
    lesson:
      "A loss inside a process looks like a shortage from the supplier. Compare what went in with what should have gone in before you call him.",
    sap: "Post the actual consumption of the process order instead of backflushing it, and watch the yield of the phase.",
  },
  {
    key: "tapeslow",
    place: "line:2",
    stops: [],
    how: "slow",
    clue: "torn",
    guilty:
      "The cartons tear, so I tape them. Every one, by hand, with love. The robot waits. The robot has time.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), 0.3 + 0.03 * whole(0, 5)];
      return {
        day,
        hidden: { paces: [{ line: 2, factor, from: day * DAY }] },
        size: `${Math.round(100 * factor)}% of its normal speed`,
      };
    },
    truth:
      "The cartons tore, so Tomek taped every one of them by hand while the packing line waited for him.",
    lesson:
      "When the last line slows down, no other line runs dry. The goods pile up in front of it, and only the customer waits.",
    sap: "Confirm the real machine hours of packing and compare them with the standard values. Report the bad cartons to quality.",
  },
  {
    key: "leak",
    place: "store:3",
    stops: ALL,
    how: "gone",
    clue: "carpet",
    guilty:
      "It is wet because it drips. It drips because the hose is old. The hose is old because nobody asks me about hoses.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 9), 10 * whole(8, 16)];
      return { day, hidden: { losses: eachDay(day, 3, q) }, size: `${q} L of broth every working day` };
    },
    truth:
      "A hose on the broth store leaked. Magda put cartons on the puddle, all of them properly booked, and never wrote down the broth.",
    lesson:
      "The thing you see is often only the plaster on the problem. Ask what it covers, and not only what it is made of.",
    sap: "Losses in a store are posted as scrap (movement 551). A maintenance notification (IW21) gets the hose replaced.",
  },
  {
    key: "fertiliser",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:2",
    stops: FROM_FILLING,
    how: "gone",
    clue: "garden",
    guilty:
      "The glass is waste, I told you. But they had a mould, the poor things. A spoon from the bulk tank, and look at them now.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 8), 10 * whole(14, 26)];
      return { day, hidden: { losses: eachDay(day, 2, q) }, size: `${q} g of bulk every working day` };
    },
    truth: "Magda cured her tomatoes with antibiotic bulk from the tank. They did very well.",
    lesson: "The most expensive losses are often small in size. A few spoons of bulk are hundreds of vials.",
    sap: "Bulk belongs under batch management. Every withdrawal then names a batch and an amount, and a check of the tank shows the rest.",
  },
  {
    key: "parked",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:2",
    stops: FROM_FILLING,
    how: "place",
    clue: "drums",
    guilty:
      "The tank was in my way, so I poured some of it into drums. It is all still here. Somewhere in that row, I would say.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 8), 10 * whole(14, 26)];
      return { day, hidden: { losses: eachDay(day, 2, q, true) }, size: `${q} g of bulk every working day` };
    },
    truth:
      "Magda poured bulk from the tank into drums and put them in a row on the floor. The system believed that all of it was in the tank.",
    lesson:
      "A second place for the same material needs a second place in the system. Else one of the two is invisible.",
    sap: "Use a storage location of its own and a transfer posting (movement 311). Filling can then find the bulk.",
  },
  {
    key: "builder",
    place: "line:2",
    stops: [],
    how: "slow",
    clue: "pyramid",
    guilty:
      "The boxes are empty, but the pyramid needs a steady hand. My hand cannot be at the line as well.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), 0.3 + 0.03 * whole(0, 5)];
      return {
        day,
        hidden: { paces: [{ line: 2, factor, from: day * DAY }] },
        size: `${Math.round(100 * factor)}% of its normal speed`,
      };
    },
    truth:
      "Tomek built his pyramid of empty boxes during the shift, and the packing line ran on its slowest setting.",
    lesson:
      "The log says that the line was busy, because it was switched on. Busy hours and good packs are two different figures.",
    sap: "Confirm quantity and time together for every operation. The difference to the standard values is the missing speed.",
  },
  // Four more things, and what they can mean.
  {
    key: "village",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:0",
    stops: [],
    how: "gone",
    clue: "suitcase",
    guilty: "There is a village without a road. The postman there takes a suitcase. He does not take a form.",
    draw: ({ whole }) => {
      const [day, q] = [whole(2, 7), 5 * whole(6, 10)];
      return { day, hidden: { losses: eachDay(day, 0, q) }, size: `${q} packs every working day` };
    },
    truth:
      "Noor filled a suitcase with packs every morning and sent it to a village without a pharmacy. The packs were good, the reason was good, and the hospital waited.",
    lesson:
      "A good reason does not make a gap smaller. If there is no way to ask for something, people stop asking, and you only see the empty shelf.",
    sap: "A donation is a goods issue like any other (movement 201 on a cost center, or a delivery free of charge). Then the packs are no longer promised to somebody else.",
  },
  {
    key: "reserve",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:1",
    stops: PACKING,
    how: "place",
    clue: "suitcase",
    guilty:
      "When the line stands still, everybody comes to me. So I keep something for the bad days. The bad days do come.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 8), 20 * whole(10, 20)];
      return { day, hidden: { losses: eachDay(day, 1, q, true) }, size: `${q} vials every working day` };
    },
    truth:
      "Noor put filled vials aside for the day on which the line would stop. The hidden reserve grew, and because of it the line stopped.",
    lesson:
      "People build a secret stock when they do not trust the official one. It protects one person and starves everybody else. Ask what the reserve is afraid of.",
    sap: "A reserve belongs into the safety stock of the material, where MRP can see it. Vials in another place need a transfer posting (movement 311).",
  },
  {
    key: "home",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:5",
    stops: PACKING,
    how: "place",
    clue: "house",
    guilty:
      "Everybody needs a house. In this town you pay a fortune, and here the walls come on a pallet. I am adding a bedroom.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 5), 10 * whole(7, 13)];
      return { day, hidden: { losses: eachDay(day, 5, q, true) }, size: `${q} cartons every working day` };
    },
    truth:
      "Tomek built his house from new cartons, and added a few every morning. All of them were still in the plant, and none of them could be used.",
    lesson:
      "Stock that is there but cannot be used counts double: once in the books, and once as the order that nobody places.",
    sap: "What cannot be used belongs in blocked stock (movement 344), or it is scrapped (movement 551). MRP then stops counting on it.",
  },
  {
    key: "byear",
    place: "line:2",
    stops: [],
    how: "over",
    clue: "house",
    guilty:
      "I can hear the machine from inside. It sounds like a full day, so I write down a full day. I have good ears.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), 0.5 + 0.05 * whole(0, 5)];
      return {
        day,
        hidden: { claims: [{ line: 2, m: 0, factor, from: day * DAY }] },
        size: `only ${Math.round(100 * factor)}% of the confirmed packs were made`,
      };
    },
    truth:
      "Tomek confirmed the packs from inside his house, by ear. The machine made the right noise and too few packs.",
    lesson:
      "An estimate becomes a fact on the day somebody types it in. After that nobody can see that it was only a sound.",
    sap: "Confirm the yield from the counter, and not from the plan. Automatic goods receipt then books only what was really made.",
  },
  {
    key: "tuned",
    place: "line:1",
    stops: FROM_FILLING,
    how: "more",
    clue: "glasses",
    guilty:
      "A vial has a tone. If it is a little flat, it needs a little more. You would not want to send out a flat one.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(3, 10), 1.25 + 0.05 * whole(0, 4)];
      return {
        day,
        hidden: { doses: [2, 8].map((m) => ({ line: 1, m, factor, from: day * DAY })) },
        size: `${Math.round(100 * (factor - 1))}% too much in every vial`,
      };
    },
    truth:
      "Bruno tuned the vials by ear, and in his ears they were only right with more in them than the recipe allows.",
    lesson:
      "Everybody has a private idea of quality. If it differs from the standard, the difference is paid by the store before the line.",
    sap: "The target quantity stands in the recipe, and the scale on the line shows the actual one. Post the actual one on the process order (movement 261).",
  },
  {
    key: "sorted",
    isCarried: true, // before the shift somebody can be seen with it
    place: "store:4",
    stops: FROM_FILLING,
    how: "place",
    clue: "glasses",
    guilty:
      "I knock on them before they come in. The ones that sound nice I put aside, for a special occasion. There are a lot of nice ones.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 5), 50 * whole(10, 16)];
      return {
        day,
        hidden: { losses: eachDay(day, 4, q, true) },
        size: `${q} empty vials every working day`,
      };
    },
    truth:
      "Bruno sorted the empty vials by their sound and put the best ones aside. The line ran dry in front of a pile of excellent glass.",
    lesson:
      "A check that nobody asked for is also a step in the process. It takes stock and time, and neither the plan nor the system knows it.",
    sap: "Goods under inspection belong in quality inspection stock. They come back with a usage decision (movement 321), and not on a special occasion.",
  },
  {
    key: "still",
    place: "line:0",
    stops: FROM_FILLING,
    how: "over",
    clue: "goldfish",
    guilty:
      "The scale beeps, and he does not like the beep. So I write down what the batch should give. It is a very reliable batch.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), 0.5 + 0.05 * whole(0, 5)];
      return {
        day,
        hidden: { claims: [{ line: 0, m: 2, factor, from: day * DAY }] },
        size: `only ${Math.round(100 * factor)}% of the confirmed bulk was made`,
      };
    },
    truth:
      "Ilse did not weigh the bulk any more, because the scale disturbed the goldfish. She confirmed what the recipe promised, and the tank held far less.",
    lesson:
      "If a measured value always matches the plan exactly, it was probably not measured. Real figures wobble.",
    sap: "Look for confirmations whose yield is always equal to the order quantity. In a real plant they are a warning, and not a success.",
  },
  {
    key: "bath",
    place: "store:3",
    stops: ALL,
    how: "gone",
    clue: "goldfish",
    guilty:
      "The flask is only for the day. At night he has a tub, and he likes it warm and a little yellow. Fresh, every evening.",
    draw: ({ whole }) => {
      const [day, q] = [whole(1, 9), 10 * whole(8, 16)];
      return { day, hidden: { losses: eachDay(day, 3, q) }, size: `${q} L of broth every working day` };
    },
    truth: "Ilse filled the tub of the goldfish with fresh broth every day. He has never looked better.",
    lesson:
      "What seems small next to one shift is large over a month. Multiply every habit by the number of days before you call it harmless.",
    sap: "Every withdrawal needs a goods issue (movement 201 on a cost center). With one, somebody would have asked after the second day.",
  },
  // Nothing on the floor points to these.
  {
    key: "ear",
    place: "line:1",
    stops: PACKING,
    how: "over",
    clue: null,
    who: "bruno",
    guilty: "I type in what Sabine should have made. She tries so hard. Who am I to write down less?",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), 0.5 + 0.05 * whole(0, 5)];
      return {
        day,
        hidden: { claims: [{ line: 1, m: 1, factor, from: day * DAY }] },
        size: `only ${Math.round(100 * factor)}% of the confirmed vials were made`,
      };
    },
    truth:
      "Bruno confirmed what the filler should have made, and not what the counter showed. The system saw a full vial buffer, and packing saw an empty one.",
    lesson:
      "A confirmation is a statement by a person, and a counter is a measurement. When the two differ, the plan follows the person.",
    sap: "Compare the confirmed yield (CO11N, or the process order confirmation) with the machine counter. An interface from the line can post the yield by itself.",
  },
  {
    key: "round",
    place: "line:2",
    stops: [],
    how: "over",
    clue: null,
    who: "tomek",
    guilty: "I write round numbers. A round number looks as if somebody has worked. The rest comes tomorrow.",
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), 0.5 + 0.05 * whole(0, 5)];
      return {
        day,
        hidden: { claims: [{ line: 2, m: 0, factor, from: day * DAY }] },
        size: `only ${Math.round(100 * factor)}% of the confirmed packs were made`,
      };
    },
    truth:
      "Tomek confirmed round numbers, always above what the packing line had made. The system promised packs to the hospital that had never been packed.",
    lesson:
      "The last confirmation before the customer is the one that turns into a promise. An error there is late the same day.",
    sap: "Compare the confirmed yield with the counter of the line at the end of every shift, and correct it with a cancellation (CO13) before the truck is planned.",
  },
  ...[
    [3, ALL, "broth", "The driver is a poet. He said the drums are full of possibility."],
    [
      4,
      FROM_FILLING,
      "empty vials",
      "The pallets are lighter than last year. I thought it was me, from the gym.",
    ],
    [
      5,
      PACKING,
      "cartons",
      "The paper from the supplier is always perfect. I sign it, I file it. Who opens a sealed box?",
    ],
  ].map(([m, stops, what, guilty]) => ({
    key: "short" + m,
    place: "store:" + m,
    stops,
    how: "fewer",
    clue: null,
    who: "magda",
    guilty,
    draw: ({ whole }) => {
      const [day, factor] = [whole(1, 8), (m === 3 ? 0.2 : 0.4) + 0.05 * whole(0, 6)];
      return {
        day,
        hidden: { shorts: [{ m, factor, from: day * DAY }] },
        size: `only ${Math.round(100 * factor)}% of every delivery was in it`,
      };
    },
    truth: `The supplier sent less than the delivery note said. Magda signed for the ${what} on the paper, and the system booked the paper.`,
    lesson:
      "The gate is where the outside world enters your records. An error there is believed by everybody after it.",
    sap: "Count at goods receipt and post what is there (movement 101 with the real quantity). The difference goes to the supplier as a claim.",
  })),
];

/** What people say when they know nothing about it. Not all of it helps, and some of it blames the wrong one. */
export const PEOPLE = {
  ilse: {
    name: "Ilse, purification",
    at: "line:0",
    says: [
      "I make bulk. What they do with it down there is between them and God.",
      "Batches come out, batches get tested. Ask the ones who shout.",
      "My columns do not know what day it is. I envy them.",
      "If you want to know what happened, you have to look at what did not happen. That was a question once.",
    ],
  },
  bruno: {
    name: "Bruno, filling",
    at: "line:1",
    says: [
      "If there is bulk and there is glass, I fill. If not, I polish Sabine. She has never been so shiny.",
      "Everybody looks at the filler. Nobody asks how the filler feels.",
      "I have been here for nineteen years, and the computer still does not know my birthday.",
      "The day began well. Then it became a day.",
    ],
  },
  tomek: {
    name: "Tomek, packing",
    at: "line:2",
    says: [
      "I pack what comes. When nothing comes, I stand here and look guilty. It is a talent.",
      "It is always packing, isn't it? We are the last ones, so we are the late ones.",
      "The robot says nothing, and nobody suspects the robot. I learn from it.",
      "Before you ask: no. After you ask: also no. But nicely.",
    ],
  },
  noor: {
    name: "Noor, hand packing",
    at: "line:3",
    says: [
      "I get the orders the machine does not like. I would look before the machine, not behind it.",
      "I count every pack I make. I cannot count what never reaches me.",
      "You are asking. That is more than the last one did.",
      "A shelf does not lie. It only waits until somebody looks.",
    ],
  },
  magda: {
    name: "Magda, warehouse",
    at: "warehouse",
    says: [
      "My warehouse is in order. If the computer says something else, then the computer should come and look.",
      "Ask filling. When something is missing, ask filling.",
      "I have three keys and one back. Please choose your question well.",
      "The forklift was here yesterday. So was I. We can both prove it.",
    ],
  },
};

/** Who is asked about a cause. */
export const whoOf = ({ clue, who }) => (clue ? THINGS[clue].who : who);
