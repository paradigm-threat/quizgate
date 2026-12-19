#!/usr/bin/env python3
"""Write curricula/catalog.json and generate missing ladder packs from it.

The catalog is the coverage contract. Pack files are preliminary AI templates
in testing: short recall checks for obvious school topics, not textbooks.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DISCLAIMER = (
    "Testing · preliminary AI-generated template. "
    "Short recall of obvious school topics; not a finished curriculum."
)

SUBJECTS = [
    ("math", "Math"),
    ("ela", "Reading and language"),
    ("science", "Science"),
    ("social", "Social studies and geography"),
    ("health", "Health"),
    ("computers", "Computer basics"),
    ("arts", "Arts"),
    ("music", "Music"),
    ("pe", "PE and safety"),
    ("language", "World languages"),
    ("civics", "Civics and economics"),
]

BANDS = [
    ("early", 5, 8, "Early grades"),
    ("upper", 8, 10, "Upper elementary"),
    ("middle", 10, 13, "Middle school"),
    ("early-high", 13, 15, "Early high school"),
    ("late-high", 15, 18, "Late high school"),
]


def q(spoken, correct, distractors, symbolic=""):
    choices = [correct] + list(distractors)
    # Keep 3–4 unique choices, correct first then shuffled stably by sort of others.
    uniq = []
    for c in choices:
        if c not in uniq:
            uniq.append(c)
    while len(uniq) < 3:
        uniq.append(f"none-{len(uniq)}")
    return {
        "spoken": spoken,
        "symbolic": symbolic,
        "choices": uniq[:4],
        "correct": correct,
    }


# Obvious topic inventories + one short accurate ask each.
BANK = {
    "math": {
        "early": [
            ("add-sub-20", "Add and subtract within 20", q("What is 8 + 7?", "15", ["14", "16", "13"], "8 + 7 = _")),
            ("place-value-100", "Place value to 100", q("In 47, what digit is in the tens place?", "4", ["7", "47", "11"])),
            ("skip-count", "Skip counting by 2, 5, and 10", q("What comes next: 5, 10, 15, ?", "20", ["16", "25", "18"])),
            ("shapes-2d", "Basic 2D shapes", q("How many sides does a triangle have?", "3", ["4", "5", "2"])),
            ("time-hour", "Tell time to the hour", q("If the hour hand is on 3 and the minute hand is on 12, what time is it?", "3:00", ["12:03", "3:30", "2:00"])),
            ("money-coins", "Identify coins", q("Which coin is worth 25 cents?", "quarter", ["dime", "nickel", "penny"])),
            ("even-odd", "Even and odd", q("Is 8 even or odd?", "even", ["odd", "prime", "half"])),
            ("measure-length", "Compare length", q("Which is longer?", "1 meter", ["1 centimeter", "1 millimeter", "1 inch"])),
        ],
        "upper": [
            ("place-value-1000", "Place value to 1,000", q("In 582, what digit is in the hundreds place?", "5", ["8", "2", "582"])),
            ("multi-digit-add", "Add and subtract multi-digit numbers", q("What is 245 + 130?", "375", ["365", "385", "275"], "245 + 130 = _")),
            ("mult-facts", "Multiplication facts", q("What is 6 × 7?", "42", ["36", "48", "13"], "6 × 7 = _")),
            ("div-facts", "Division facts", q("What is 56 ÷ 8?", "7", ["6", "8", "9"], "56 ÷ 8 = _")),
            ("fractions-intro", "Fractions as parts of a whole", q("What fraction is one of four equal parts?", "1/4", ["1/2", "1/3", "4/1"])),
            ("perimeter", "Perimeter of rectangles", q("A rectangle is 5 by 3. What is its perimeter?", "16", ["15", "8", "13"])),
            ("area-rect", "Area of rectangles", q("A rectangle is 4 by 3. What is its area?", "12", ["7", "14", "9"])),
            ("elapsed-time", "Elapsed time", q("School starts at 8:00 and ends at 3:00. How many hours is that?", "7", ["5", "8", "11"])),
        ],
        "middle": [
            ("integers", "Integers and absolute value", q("What is the absolute value of -9?", "9", ["-9", "0", "1"])),
            ("ratios", "Ratios and rates", q("If 2 pencils cost 50 cents, what is the unit price?", "25 cents", ["50 cents", "2 cents", "100 cents"])),
            ("percents", "Percents", q("What is 25% of 80?", "20", ["25", "40", "16"])),
            ("expressions", "Simple algebraic expressions", q("If x = 4, what is 3x + 2?", "14", ["9", "12", "24"])),
            ("one-step-eq", "One-step equations", q("Solve: x + 5 = 12", "7", ["17", "5", "12"], "x + 5 = 12")),
            ("coordinate", "Coordinate plane", q("Which axis is horizontal?", "x-axis", ["y-axis", "origin", "quadrant"])),
            ("mean-median", "Mean and median", q("What is the mean of 2, 4, and 6?", "4", ["6", "2", "12"])),
            ("volume-prism", "Volume of rectangular prisms", q("A box is 2 by 3 by 4. What is its volume?", "24", ["9", "12", "18"])),
        ],
        "early-high": [
            ("linear-eq", "Linear equations", q("Solve: 2x + 3 = 11", "4", ["7", "5", "8"], "2x + 3 = 11")),
            ("slope", "Slope of a line", q("What is the slope of y = 3x + 1?", "3", ["1", "0", "-3"])),
            ("inequalities", "Linear inequalities", q("Which value satisfies x > 4?", "5", ["4", "3", "0"])),
            ("exponents", "Exponent rules", q("What is 2^3?", "8", ["6", "5", "9"])),
            ("pythagorean", "Pythagorean theorem", q("A right triangle has legs 3 and 4. What is the hypotenuse?", "5", ["6", "7", "12"])),
            ("functions-intro", "Function notation intro", q("If f(x) = x + 2, what is f(5)?", "7", ["5", "2", "10"])),
            ("systems-intro", "Systems of equations intro", q("If x + y = 5 and x = 2, what is y?", "3", ["2", "5", "7"])),
            ("angle-pairs", "Complementary and supplementary angles", q("Two complementary angles add to what?", "90 degrees", ["180 degrees", "360 degrees", "45 degrees"])),
        ],
        "late-high": [
            ("quadratics", "Quadratic equations", q("Solve: x^2 = 49. One solution is?", "7", ["14", "21", "9"])),
            ("trig-ratios", "Sine, cosine, tangent", q("In a right triangle, sine is opposite over what?", "hypotenuse", ["adjacent", "opposite", "leg"])),
            ("probability", "Basic probability", q("A fair coin is flipped. Probability of heads?", "1/2", ["1", "0", "1/6"])),
            ("exp-growth", "Exponential growth", q("If a quantity doubles each year from 3, what is it after 2 years?", "12", ["6", "9", "5"])),
            ("sequences", "Arithmetic sequences", q("What is the next term: 4, 7, 10, ?", "13", ["12", "14", "11"])),
            ("log-intro", "Logarithms intro", q("What is log10(100)?", "2", ["10", "100", "1"])),
            ("circles", "Circle measures", q("The radius is half of what?", "diameter", ["circumference", "area", "chord"])),
            ("stats-spread", "Standard deviation idea", q("A larger standard deviation means the data are more what?", "spread out", ["equal", "smaller", "sorted"])),
        ],
    },
    "ela": {
        "early": [
            ("phonics", "Letter-sound decoding", q("Which word starts with the /b/ sound?", "ball", ["apple", "sun", "egg"])),
            ("sight-words", "Common sight words", q("Which word is 'the'?", "the", ["teh", "het", "eth"])),
            ("main-idea", "Main idea of a short text", q("A story about a lost dog coming home is mainly about what?", "the dog coming home", ["a grocery list", "a math test", "a weather map"])),
            ("synonyms", "Synonyms", q("Which word means almost the same as happy?", "glad", ["sad", "angry", "tired"])),
            ("punctuation", "End punctuation", q("Which mark ends a question?", "?", [".", "!", ","])),
            ("nouns-verbs", "Nouns and verbs", q("Which word is a noun?", "dog", ["run", "quickly", "blue"])),
            ("context-clues", "Context clues", q("If a path is 'narrow,' it is not what?", "wide", ["short", "long", "straight"])),
            ("sequence", "Story sequence", q("What usually comes first in a story?", "beginning", ["ending", "index", "glossary"])),
        ],
        "upper": [
            ("prefixes", "Prefixes and suffixes", q("What does the prefix un- usually mean?", "not", ["again", "before", "many"])),
            ("cause-effect", "Cause and effect", q("If rain caused the picnic to cancel, the canceling is the what?", "effect", ["cause", "setting", "rhyme"])),
            ("theme", "Theme of a story", q("A story about sharing toys most likely has a theme about what?", "kindness", ["weather", "fractions", "maps"])),
            ("fact-opinion", "Fact and opinion", q("Which is a fact?", "Ice is frozen water.", ["Ice is the best.", "I love ice.", "Ice is boring."])),
            ("paragraph", "Topic sentence", q("The sentence that states the main point of a paragraph is the what?", "topic sentence", ["caption", "footnote", "rhyme"])),
            ("homophones", "Homophones", q("Which word means a pair?", "pair", ["pear", "pare", "peer"])),
            ("dictionary", "Dictionary skills", q("Words in a dictionary are in what order?", "alphabetical", ["random", "length", "rhyme"])),
            ("summarize", "Summarizing", q("A summary should be what?", "shorter than the original", ["longer than the original", "only dialogue", "a title only"])),
        ],
        "middle": [
            ("inference", "Inference", q("If a character packs a suitcase, you can infer they may be doing what?", "traveling", ["sleeping only", "cooking soup", "planting corn"])),
            ("figurative", "Simile and metaphor", q("'Brave as a lion' is a what?", "simile", ["metaphor only", "pun", "hyperlink"])),
            ("point-of-view", "Point of view", q("A story told with 'I' is in which point of view?", "first person", ["second person", "third person", "no person"])),
            ("text-structure", "Text structures", q("A recipe is usually which structure?", "sequence", ["compare only", "rhyme", "drama"])),
            ("evidence", "Citing text evidence", q("When answering a reading question, you should use what from the text?", "evidence", ["guesses only", "the cover color", "the page number only"])),
            ("greek-latin", "Common Greek and Latin roots", q("The root bio- relates to what?", "life", ["earth", "sound", "writing"])),
            ("claims", "Claim and support", q("A claim is a statement that needs what?", "support", ["a rhyme", "a drawing only", "a page number only"])),
            ("tone", "Tone", q("If a writer uses playful words, the tone is likely what?", "playful", ["tragic", "silent", "numeric"])),
        ],
        "early-high": [
            ("rhetoric", "Ethos, pathos, logos", q("An appeal to logic is called what?", "logos", ["ethos", "pathos", "mythos"])),
            ("irony", "Irony", q("When the opposite of what is expected happens, that is often what?", "irony", ["onomatopoeia", "alliteration", "index"])),
            ("thesis", "Thesis statement", q("The main claim of an essay is the what?", "thesis", ["footer", "caption", "rhyme"])),
            ("counterclaim", "Counterclaim", q("A counterclaim is the what?", "opposing view", ["title", "citation style only", "page header"])),
            ("sonnet", "Poetry forms intro", q("A traditional sonnet has how many lines?", "14", ["10", "12", "16"])),
            ("tragedy", "Tragedy and comedy", q("A tragedy usually ends with what?", "a serious downfall", ["only jokes", "a recipe", "a map"])),
            ("citations", "Citing sources", q("Copying someone else's words without credit is called what?", "plagiarism", ["summary", "paraphrase with credit", "outlining"])),
            ("diction", "Word choice", q("A writer's word choice is called what?", "diction", ["syntax only", "meter only", "genre only"])),
        ],
        "late-high": [
            ("satire", "Satire", q("Writing that uses humor to criticize is called what?", "satire", ["ode", "haiku", "manual"])),
            ("allusion", "Allusion", q("A brief reference to a well-known story or person is an what?", "allusion", ["stanza", "index", "caption"])),
            ("synthesis", "Synthesizing sources", q("Combining ideas from several sources is called what?", "synthesis", ["plagiarism", "outlining only", "skimming only"])),
            ("rhetorical-analysis", "Rhetorical analysis", q("Rhetorical analysis looks at how a text does what?", "persuades", ["counts syllables only", "lists page numbers", "draws maps"])),
            ("research-question", "Research questions", q("A good research question is usually what?", "focused", ["already answered by one word", "a yes-only slogan", "unrelated to sources"])),
            ("voice", "Author voice", q("An author's distinctive way of writing is called what?", "voice", ["margin", "font size", "page count"])),
            ("logical-fallacy", "Common logical fallacies", q("Attacking the person instead of the argument is which fallacy?", "ad hominem", ["alliteration", "foreshadowing", "denouement"])),
            ("revision", "Revision vs editing", q("Revision focuses mainly on what?", "ideas and organization", ["only commas", "only spelling", "only font"])),
        ],
    },
    "science": {
        "early": [
            ("living-nonliving", "Living and nonliving", q("Which is living?", "tree", ["rock", "chair", "cloud"])),
            ("plants-need", "What plants need", q("Plants need sunlight, water, and what else to grow?", "air", ["plastic", "metal", "glass"])),
            ("animal-groups", "Animal groups", q("A dog is which kind of animal?", "mammal", ["insect", "fish", "bird"])),
            ("weather", "Weather types", q("Frozen rain falling as white flakes is called what?", "snow", ["fog", "dew", "hail only as rain"])),
            ("senses", "Five senses", q("Which sense uses the eyes?", "sight", ["hearing", "smell", "taste"])),
            ("day-night", "Day and night", q("Day and night are caused mainly by Earth's what?", "rotation", ["color", "size", "name"])),
            ("push-pull", "Pushes and pulls", q("Opening a door is usually a what?", "pull or push", ["a color", "a sound only", "a taste"])),
            ("recycle", "Reduce, reuse, recycle", q("Using a bottle again is called what?", "reuse", ["waste", "burn", "hide"])),
        ],
        "upper": [
            ("life-cycle", "Life cycles", q("A caterpillar becoming a butterfly is part of a what?", "life cycle", ["food label", "map key", "math fact"])),
            ("ecosystem", "Habitats and ecosystems", q("A desert is an example of a what?", "habitat", ["syllable", "coin", "verb"])),
            ("states-matter", "Solids, liquids, gases", q("Ice is water in which state?", "solid", ["liquid", "gas", "plasma only"])),
            ("food-chain", "Food chains", q("In a food chain, plants are usually what?", "producers", ["consumers only", "decomposers only", "rocks"])),
            ("magnet", "Magnets", q("A magnet attracts what?", "iron", ["wood", "plastic", "paper"])),
            ("earth-sun-moon", "Earth, sun, and moon", q("The moon shines mainly because it does what?", "reflects sunlight", ["makes its own fire", "is a star", "is a planet with cities"])),
            ("simple-machine", "Simple machines", q("A ramp is which simple machine?", "inclined plane", ["pulley only", "screw only", "wheelbarrow only"])),
            ("human-body-systems", "Major body systems", q("The heart is part of which system?", "circulatory", ["digestive only", "skeletal only", "nervous only"])),
        ],
        "middle": [
            ("cells", "Plant and animal cells", q("The control center of a cell is the what?", "nucleus", ["cell wall only", "vacuole only", "chloroplast only in animals"])),
            ("photosynthesis", "Photosynthesis", q("Photosynthesis mainly happens in which plant part?", "leaves", ["roots only", "flowers only", "seeds only"])),
            ("atoms", "Atoms and elements", q("The smallest unit of an element is an what?", "atom", ["cell", "rock", "tissue"])),
            ("newton", "Newton's laws intro", q("An object at rest stays at rest unless acted on by a what?", "force", ["color", "name", "song"])),
            ("energy-forms", "Forms of energy", q("Energy of motion is called what?", "kinetic", ["potential", "chemical only", "nuclear only"])),
            ("plate-tectonics", "Plate tectonics intro", q("Earthquakes often happen near what?", "plate boundaries", ["cloud tops", "river mouths only", "deserts only"])),
            ("weather-climate", "Weather vs climate", q("Climate is weather over a long what?", "time", ["minute", "second", "hour only"])),
            ("heredity-intro", "Inherited traits", q("Eye color is mainly an example of a what?", "inherited trait", ["learned recipe", "map skill", "coin value"])),
        ],
        "early-high": [
            ("scientific-method", "Scientific method", q("A testable scientific guess is a what?", "hypothesis", ["conclusion only", "title", "legend"])),
            ("periodic-table", "Periodic table", q("H is the symbol for which element?", "hydrogen", ["helium", "iron", "oxygen"])),
            ("chemical-physical", "Chemical vs physical change", q("Burning wood is mainly a what?", "chemical change", ["physical change only", "phase name only", "map change"])),
            ("cell-division", "Mitosis intro", q("Mitosis produces cells with what?", "the same chromosome number", ["no nucleus", "half the DNA always", "new species"])),
            ("dna-intro", "DNA intro", q("DNA stores what?", "genetic information", ["only water", "only sugar", "only soil"])),
            ("waves", "Waves intro", q("Sound travels as a what?", "wave", ["rock", "shadow only", "magnet only"])),
            ("ecology-energy", "Energy in ecosystems", q("Energy in most ecosystems starts with what?", "the sun", ["the moon", "plastic", "metal"])),
            ("climate-human", "Human effects on climate", q("Burning fossil fuels adds which gas to the air?", "carbon dioxide", ["oxygen only", "nitrogen only as the main add", "helium"])),
        ],
        "late-high": [
            ("stoich-intro", "Chemical equations intro", q("In a balanced equation, atoms on both sides are what?", "equal in number", ["always zero", "always metals", "random"])),
            ("evolution", "Natural selection intro", q("Natural selection favors traits that help what?", "survival and reproduction", ["rock hardness", "coin value", "map color"])),
            ("homeostasis", "Homeostasis", q("Homeostasis means keeping internal conditions what?", "stable", ["random", "frozen", "absent"])),
            ("electricity", "Basic circuits", q("A closed circuit allows what to flow?", "electric current", ["sound only", "light only", "soil"])),
            ("genetics-punnett", "Punnett squares intro", q("A Punnett square predicts what?", "trait probabilities", ["weather", "spelling", "map scale"])),
            ("astronomy", "Solar system", q("Which planet is known for its rings?", "Saturn", ["Mercury", "Venus", "Mars"])),
            ("scientific-notation", "Scientific notation", q("1,200 in scientific notation is what?", "1.2 × 10^3", ["12 × 10^3", "1.2 × 10^2", "0.12 × 10^2"])),
            ("lab-safety", "Lab safety", q("In a lab, you should wear what to protect your eyes?", "goggles", ["headphones", "a scarf", "sandals"])),
        ],
    },
}

# Remaining subjects: compact obvious topics, written inline below in build().
MORE = {
    "social": {
        "early": [
            ("maps-globe", "Maps and globes", q("A globe is a model of what?", "Earth", ["the moon only", "a classroom", "a book"])),
            ("continents", "Continents", q("How many continents are commonly taught?", "7", ["5", "6", "8"])),
            ("community-helpers", "Community helpers", q("Who puts out fires?", "firefighter", ["librarian", "pilot", "baker"])),
            ("cardinal", "Cardinal directions", q("The opposite of north is what?", "south", ["east", "west", "up"])),
            ("family-history", "Family and history", q("History is the study of what?", "the past", ["only math", "only weather", "only spelling"])),
            ("rules-laws", "Rules and laws", q("Laws are rules a community agrees to what?", "follow", ["ignore", "hide", "sell"])),
            ("needs-wants", "Needs and wants", q("Which is a need?", "water", ["a video game", "a toy", "a sticker"])),
            ("holidays-civic", "Civic holidays", q("Independence Day in the United States is in which month?", "July", ["January", "March", "October"])),
        ],
        "upper": [
            ("us-regions", "U.S. regions", q("Alaska is in which country?", "United States", ["Canada only", "Mexico", "Brazil"])),
            ("branches-intro", "Three branches intro", q("Who makes federal laws in the U.S.?", "Congress", ["the courts only", "the military", "the states' governors only"])),
            ("economy-goods", "Goods and services", q("A haircut is a what?", "service", ["good", "mineral", "continent"])),
            ("latitude", "Latitude and longitude", q("The equator is at which latitude?", "0 degrees", ["90 degrees", "45 degrees", "180 degrees"])),
            ("native-history", "Indigenous peoples intro", q("Indigenous peoples lived in the Americas before what?", "European colonization", ["the internet", "airplanes", "cars"])),
            ("colonies", "Colonial America intro", q("The 13 colonies later became the first U.S. what?", "states", ["planets", "oceans", "continents"])),
            ("natural-resources", "Natural resources", q("Wood from trees is a what?", "natural resource", ["manufactured law", "cardinal direction", "time zone"])),
            ("citizenship", "Citizenship basics", q("A citizen has rights and what?", "responsibilities", ["only toys", "only tests", "only maps"])),
        ],
        "middle": [
            ("ancient-civ", "Ancient civilizations", q("Ancient Egypt developed along which river?", "Nile", ["Amazon", "Mississippi", "Danube"])),
            ("middle-ages", "Middle Ages intro", q("Castles are most associated with which period?", "Middle Ages", ["Space Age", "Ice Age only", "Information Age"])),
            ("renaissance", "Renaissance intro", q("The Renaissance began in which country?", "Italy", ["Japan", "Brazil", "Canada"])),
            ("exploration", "Age of exploration", q("Columbus sailed in which year?", "1492", ["1776", "1620", "1865"])),
            ("revolution", "American Revolution", q("The Declaration of Independence was adopted in which year?", "1776", ["1492", "1861", "1914"])),
            ("constitution", "U.S. Constitution", q("The U.S. Constitution is the supreme what of the land?", "law", ["map", "song", "river"])),
            ("civil-war", "U.S. Civil War intro", q("The U.S. Civil War was fought mainly over union and what?", "slavery", ["the internet", "space travel", "the gold rush only"])),
            ("world-geo", "World geography", q("The largest ocean is the what?", "Pacific", ["Atlantic", "Indian", "Arctic"])),
        ],
        "early-high": [
            ("industrial", "Industrial Revolution", q("The Industrial Revolution increased the use of what?", "machines and factories", ["only handwritten books", "only farming without tools", "only sailing"])),
            ("ww1", "World War I", q("World War I ended in which year?", "1918", ["1776", "1945", "1969"])),
            ("ww2", "World War II", q("World War II ended in which year?", "1945", ["1918", "1939", "1963"])),
            ("cold-war", "Cold War intro", q("The Cold War was mainly between the U.S. and which country?", "Soviet Union", ["Brazil", "India", "Australia"])),
            ("civil-rights", "Civil rights movement", q("Martin Luther King Jr. is most associated with which movement?", "civil rights", ["space race only", "gold rush", "industrial patents"])),
            ("geo-regions", "World regions", q("The Middle East is mostly on which continent?", "Asia", ["South America", "Australia", "Antarctica"])),
            ("migration", "Migration", q("Moving from one country to live in another is called what?", "immigration", ["erosion", "evaporation", "photosynthesis"])),
            ("primary-source", "Primary sources", q("A diary from the time of an event is a what?", "primary source", ["secondary source only", "myth only", "caption"])),
        ],
        "late-high": [
            ("imperialism", "Imperialism", q("Imperialism is when a country extends what over others?", "power or control", ["only recipes", "only songs", "only sports"])),
            ("decolonization", "Decolonization", q("Decolonization means colonies gaining what?", "independence", ["more kings", "less maps", "new oceans"])),
            ("globalization", "Globalization", q("Globalization increases connections among what?", "countries and economies", ["only one village", "only one family", "only one school"])),
            ("human-rights", "Human rights", q("Human rights belong to whom?", "all people", ["only rulers", "only adults in one city", "only landowners"])),
            ("genocide-aware", "Genocide awareness", q("Genocide is the deliberate destruction of a what?", "people or group", ["mountain", "river", "language test"])),
            ("un", "United Nations", q("The United Nations was founded mainly to promote what?", "peace and cooperation", ["one world language only", "a single sports league", "one currency only"])),
            ("geo-econ", "Resources and trade routes", q("The Suez Canal connects which two seas?", "Mediterranean and Red", ["Black and Baltic", "Caspian and Aral", "North and Irish"])),
            ("historiography", "Interpreting history", q("Historians compare sources to do what?", "build a supported account", ["ignore dates", "avoid evidence", "copy one rumor"])),
        ],
    },
    "health": {
        "early": [
            ("hygiene", "Handwashing and hygiene", q("When should you wash your hands?", "before eating", ["never", "only at night once a year", "only after painting"])),
            ("food-groups", "Food groups", q("Which is a fruit?", "apple", ["bread", "cheese", "chicken"])),
            ("exercise", "Daily movement", q("Exercise helps keep the body what?", "strong and healthy", ["invisible", "asleep always", "unable to grow"])),
            ("sleep", "Sleep", q("School-age children usually need how much sleep?", "about 9–12 hours", ["2 hours", "4 hours", "20 minutes"])),
            ("germs", "Germs", q("Covering a cough helps stop the spread of what?", "germs", ["sunlight", "gravity", "echoes"])),
            ("safety-stranger", "Trusted adults", q("If you are lost, you should ask whom?", "a trusted adult or helper", ["nobody ever", "a stranger to go far away", "to hide"])),
            ("teeth", "Dental care", q("How often should you brush your teeth?", "twice a day", ["once a year", "never", "once a month"])),
            ("feelings", "Naming feelings", q("Feeling scared is a kind of what?", "emotion", ["vegetable", "continent", "fraction"])),
        ],
        "upper": [
            ("nutrition-label", "Nutrition basics", q("A balanced plate includes fruits, vegetables, grains, and what?", "protein", ["only candy", "only soda", "only chips"])),
            ("puberty-intro", "Growing and changing", q("Puberty is a time when the body does what?", "grows and changes", ["stops needing sleep", "stops needing food", "stops growing forever"])),
            ("first-aid", "Minor first aid", q("For a small cut, you should first do what?", "clean it and cover it", ["ignore it always", "rub dirt in it", "wait a week"])),
            ("medicine-safety", "Medicine safety", q("Medicine should be taken only with help from whom?", "a parent or doctor", ["a classmate", "a stranger online", "nobody reading the label"])),
            ("internet-safety", "Online safety", q("You should not share what online with strangers?", "personal information", ["a public sports score", "a weather word", "a color name"])),
            ("bullying", "Bullying", q("If someone is bullied, a good step is to do what?", "tell a trusted adult", ["join in", "hide it forever", "bully back"])),
            ("sun-safety", "Sun safety", q("Sunscreen helps protect skin from what?", "UV rays", ["rain only", "wind only", "sound"])),
            ("water", "Hydration", q("The best everyday drink for thirst is usually what?", "water", ["soda", "energy drink", "syrup"])),
        ],
        "middle": [
            ("mental-health", "Mental health basics", q("Talking to a trusted adult about stress is a form of what?", "getting help", ["weakness only", "cheating", "hiding"])),
            ("refusal", "Refusal skills", q("If someone pressures you to do something unsafe, you can say what?", "no", ["yes always", "maybe without thinking", "nothing and go along"])),
            ("cpr-aware", "Emergency awareness", q("The emergency number in the U.S. is what?", "911", ["411", "311", "611"])),
            ("nutrition-sugar", "Sugar and drinks", q("Drinks with a lot of added sugar should be what?", "limited", ["the only drink", "required every hour", "used instead of water always"])),
            ("fitness-fitt", "Fitness components", q("Cardio exercise mainly works the heart and what?", "lungs", ["hair", "nails only", "teeth only"])),
            ("substances-intro", "Alcohol, tobacco, drugs", q("Tobacco and vaping can harm the what?", "lungs", ["only hair color", "only shoe size", "only handwriting"])),
            ("consent-respect", "Respect and consent", q("Consent means a clear what?", "yes", ["silence only", "pressure", "a guess"])),
            ("sleep-teens", "Teen sleep", q("Teens generally need about how much sleep?", "8–10 hours", ["3 hours", "4 hours", "1 hour"])),
        ],
        "early-high": [
            ("nutrition-macros", "Macronutrients", q("Proteins, carbohydrates, and fats are what?", "macronutrients", ["vitamins only", "minerals only", "water only"])),
            ("sti-aware", "Infectious disease basics", q("Many infections spread through what?", "germs", ["sunlight", "gravity", "magnets"])),
            ("stress", "Stress management", q("A healthy way to handle stress is what?", "exercise or talking it out", ["ignoring sleep always", "skipping all meals", "isolating forever"])),
            ("cpr-steps", "CPR awareness", q("CPR is used when someone is not what?", "breathing normally", ["hungry", "tired", "late"])),
            ("media-literacy-health", "Health media claims", q("A health ad online should be checked against what?", "reliable sources", ["only the ad itself", "rumors", "anonymous comments only"])),
            ("relationships", "Healthy relationships", q("A healthy relationship includes what?", "respect", ["fear", "control", "isolation"])),
            ("injury-prevent", "Injury prevention", q("A helmet on a bike mainly protects the what?", "head", ["shoes", "backpack", "gloves only"])),
            ("vaccines", "Vaccines intro", q("Vaccines help the body do what?", "fight certain diseases", ["grow taller always", "change eye color", "replace sleep"])),
        ],
        "late-high": [
            ("calories-balance", "Energy balance", q("If you take in more energy than you use, extra energy may be stored as what?", "fat", ["bone only", "hair only", "nails only"])),
            ("chronic-disease", "Chronic disease intro", q("Heart disease and diabetes are examples of what?", "chronic diseases", ["short jokes", "map types", "music notes"])),
            ("healthcare-system", "Getting care", q("A primary care doctor is often the first person to see for what?", "general health", ["only car repair", "only taxes", "only sports scores"])),
            ("addiction", "Addiction awareness", q("Addiction is when a person has trouble doing what?", "stopping a harmful habit", ["sleeping once", "drinking water once", "walking once"])),
            ("first-aid-advanced", "Emergency response", q("If someone is choking and cannot speak, you should do what?", "call for help and follow trained first aid", ["give water immediately always", "wait a day", "ignore it"])),
            ("public-health", "Public health", q("Public health focuses on the health of what?", "communities", ["only one athlete", "only one pet", "only one building"])),
            ("decision-making", "Health decisions", q("A good health decision considers facts and what?", "consequences", ["only dares", "only ads", "only rumors"])),
            ("wellness-plan", "Wellness habits", q("Wellness includes physical health and what?", "mental health", ["only shoe size", "only screen brightness", "only locker numbers"])),
        ],
    },
    "computers": {
        "early": [
            ("parts", "Computer parts", q("Which part do you type on?", "keyboard", ["monitor", "speaker", "printer"])),
            ("mouse", "Pointing", q("A mouse is used to do what?", "point and click", ["print paper", "cool the room", "play only music"])),
            ("hardware-software", "Hardware and software", q("An app is an example of what?", "software", ["hardware", "furniture", "a cable"])),
            ("save", "Saving work", q("Saving a file keeps it from being what?", "lost", ["printed always", "deleted from the keyboard", "turned into paper"])),
            ("icons", "Icons", q("A small picture that opens a program is an what?", "icon", ["folder of rocks", "keyboard key only", "power cord"])),
            ("internet-intro", "Internet intro", q("The internet connects what?", "computers and devices", ["only one offline calculator", "only pencils", "only bookshelves"])),
            ("password", "Passwords", q("A password should be what?", "kept private", ["posted publicly", "shared with strangers", "written on a bus"])),
            ("screen-time", "Healthy device use", q("Taking breaks from screens helps your what?", "eyes and body", ["keyboard keys", "power cord", "desk legs"])),
        ],
        "upper": [
            ("files-folders", "Files and folders", q("A folder is used to do what?", "organize files", ["print ink", "cool the CPU", "charge a phone"])),
            ("search", "Searching", q("A search engine helps you do what?", "find information", ["cook food", "wash clothes", "charge batteries"])),
            ("browser", "Web browsers", q("Chrome and Firefox are examples of what?", "browsers", ["printers", "speakers", "cables"])),
            ("email", "Email basics", q("Email is used to send what?", "messages", ["packages by truck", "only phone calls", "only paper letters"])),
            ("digital-citizenship", "Digital citizenship", q("Being kind and honest online is part of what?", "digital citizenship", ["hardware repair", "cable length", "screen size"])),
            ("input-output", "Input and output", q("A printer is an example of what?", "output device", ["input only", "storage only", "a browser"])),
            ("url", "Web addresses", q("A URL is a what?", "web address", ["password", "filename only", "keyboard key"])),
            ("copyright", "Respecting creators", q("Copying someone's work without permission can break what?", "copyright", ["gravity", "spelling only", "the clock"])),
        ],
        "middle": [
            ("binary-intro", "Binary intro", q("Computers internally use which number system?", "binary", ["roman numerals only", "tally marks only", "base 10 only"])),
            ("algorithm", "Algorithms", q("A step-by-step procedure to solve a problem is an what?", "algorithm", ["pixel", "icon", "cable"])),
            ("spreadsheet", "Spreadsheets", q("A spreadsheet is organized in what?", "rows and columns", ["only paragraphs", "only slides", "only emails"])),
            ("presentation", "Presentations", q("Slides are commonly used to do what?", "present information", ["compile code", "route networks", "format disks only"])),
            ("cyberbullying", "Cyberbullying", q("Sending cruel messages online is called what?", "cyberbullying", ["debugging", "uploading", "saving"])),
            ("malware", "Malware awareness", q("A virus that harms a computer is a type of what?", "malware", ["hardware", "password manager", "browser tab"])),
            ("networks", "Networks", q("Wi-Fi is a way to connect to a what?", "network", ["printer tray", "keyboard switch", "monitor stand"])),
            ("cloud", "Cloud storage", q("Cloud storage keeps files on what?", "remote servers", ["only a pencil case", "only paper", "only a USB always"])),
        ],
        "early-high": [
            ("programming-intro", "Programming intro", q("A programming language is used to write what?", "code", ["essays only", "maps only", "songs only"])),
            ("variable", "Variables", q("In programming, a named storage location is a what?", "variable", ["monitor", "router", "pixel"])),
            ("loop", "Loops", q("A loop is used to do what?", "repeat steps", ["shut down always", "delete the OS", "unplug power"])),
            ("conditional", "Conditionals", q("An if-statement chooses a path based on a what?", "condition", ["font", "cable color", "screen size"])),
            ("html-intro", "HTML intro", q("HTML is mainly used to structure what?", "web pages", ["spreadsheet formulas only", "CPU cooling", "Wi-Fi passwords"])),
            ("data-privacy", "Data privacy", q("Personal data should be collected only with what?", "permission and a reason", ["no notice ever", "public posting", "sale to strangers always"])),
            ("debug", "Debugging", q("Finding and fixing errors in code is called what?", "debugging", ["phishing", "spamming", "pirating"])),
            ("ai-aware", "AI awareness", q("AI systems can make mistakes, so people should still do what?", "check important results", ["trust every output blindly", "never verify", "share private data freely"])),
        ],
        "late-high": [
            ("complexity", "Algorithm efficiency intro", q("A faster algorithm usually uses less what?", "time or resources", ["screen brightness", "keyboard size", "cable color"])),
            ("data-structures", "Lists and arrays", q("An array stores items in an ordered what?", "list", ["cloud only", "cable", "pixel"])),
            ("oop-intro", "Objects intro", q("In OOP, a blueprint for objects is a what?", "class", ["cable", "browser tab", "password"])),
            ("databases", "Databases", q("A database is used to store and query what?", "data", ["only images of keyboards", "only power cords", "only monitors"])),
            ("encryption", "Encryption intro", q("Encryption is used to keep data what?", "secret from unauthorized readers", ["always public", "always deleted", "always printed"])),
            ("phishing", "Phishing", q("A fake email that tries to steal passwords is called what?", "phishing", ["debugging", "compiling", "rendering"])),
            ("open-source", "Open source", q("Open-source software makes its what available?", "source code", ["only logos", "only ads", "only invoices"])),
            ("ethics-cs", "Computing ethics", q("Using someone else's account without permission is what?", "unauthorized access", ["debugging", "open source", "cloud backup"])),
        ],
    },
    "arts": {
        "early": [
            ("colors-primary", "Primary colors", q("Which is a primary color?", "red", ["green", "orange", "purple"])),
            ("lines", "Types of lines", q("A line that goes around is often called what?", "curved", ["silent", "numeric", "salty"])),
            ("shapes-art", "Shapes in art", q("A circle is what kind of shape?", "round", ["square", "triangle", "rectangle"])),
            ("tools", "Art tools", q("You paint with a what?", "brush", ["ruler only", "stapler", "keyboard"])),
            ("self-portrait", "Portraits", q("A picture of a person is a what?", "portrait", ["landscape only", "map", "chart"])),
            ("pattern", "Patterns", q("Red, blue, red, blue is a what?", "pattern", ["sentence", "equation", "map"])),
            ("sculpture", "Sculpture", q("Clay is often used to make what?", "sculpture", ["a password", "a fraction", "a continent"])),
            ("museum", "Art viewing", q("A place that displays art is often a what?", "museum", ["kitchen", "garage only", "bus stop"])),
        ],
        "upper": [
            ("secondary-colors", "Secondary colors", q("Red and yellow make what?", "orange", ["green", "purple", "brown"])),
            ("warm-cool", "Warm and cool colors", q("Blue is usually considered a what color?", "cool", ["warm", "primary only", "neutral always"])),
            ("landscape", "Landscapes", q("A painting of outdoor scenery is a what?", "landscape", ["portrait only", "still life only", "logo"])),
            ("still-life", "Still life", q("A painting of arranged objects is a what?", "still life", ["landscape only", "portrait only", "map"])),
            ("texture", "Texture", q("Texture describes how something looks or feels, such as what?", "rough or smooth", ["loud or quiet only", "hot or cold only", "north or south"])),
            ("symmetry", "Symmetry", q("If both sides of a picture match, it has what?", "symmetry", ["rhyme", "tempo", "volume"])),
            ("collage", "Collage", q("A collage is made by doing what?", "gluing materials together", ["only singing", "only coding", "only measuring rainfall"])),
            ("artist-role", "What artists do", q("An artist creates what?", "artwork", ["only tax forms", "only bus routes", "only passwords"])),
        ],
        "middle": [
            ("value", "Value in art", q("Value in art refers to what?", "lightness and darkness", ["price only", "sound", "taste"])),
            ("perspective", "Perspective intro", q("Perspective helps show what on a flat surface?", "depth", ["smell", "taste", "temperature only"])),
            ("proportion", "Proportion", q("Proportion is about the size relationship of what?", "parts to the whole", ["only titles", "only frames", "only signatures"])),
            ("media", "Art media", q("Watercolor is a type of what?", "paint", ["clay only", "stone only", "metal only"])),
            ("art-criticism", "Looking at art", q("Describing what you see in a painting is part of what?", "art criticism", ["math proof", "map scale", "spelling bee"])),
            ("printmaking", "Printmaking", q("Printmaking makes images by doing what?", "transferring ink from a surface", ["only singing", "only coding", "only welding always"])),
            ("architecture", "Architecture", q("Architecture is the art of designing what?", "buildings", ["songs only", "recipes only", "passwords"])),
            ("culture-art", "Art and culture", q("Art can show the values of a what?", "culture", ["calculator", "keyboard", "battery"])),
        ],
        "early-high": [
            ("elements", "Elements of art", q("Line, shape, color, and texture are what?", "elements of art", ["branches of government", "food groups", "map keys"])),
            ("principles", "Principles of design", q("Balance, contrast, and rhythm are what?", "principles of design", ["punctuation marks", "lab tools", "camera modes only"])),
            ("renaissance-art", "Renaissance art intro", q("Leonardo da Vinci painted which famous portrait?", "Mona Lisa", ["Starry Night", "The Scream", "American Gothic"])),
            ("impressionism", "Impressionism intro", q("Impressionism often focused on what?", "light and color", ["only black squares", "only blueprints", "only maps"])),
            ("photography", "Photography basics", q("A camera captures what?", "images", ["only sound", "only smell", "only taste"])),
            ("graphic-design", "Graphic design", q("Graphic design often combines images and what?", "text", ["only soil", "only rainfall", "only recipes"])),
            ("curate", "Curation", q("Choosing and arranging art for display is called what?", "curating", ["eroding", "fermenting", "compiling"])),
            ("copyright-art", "Art copyright", q("An original drawing is usually protected by what?", "copyright", ["gravity", "weather", "latitude"])),
        ],
        "late-high": [
            ("modern-art", "Modern art", q("Modern art often challenged traditional ideas of what?", "beauty and subject", ["only spelling", "only fractions", "only capitals"])),
            ("contemporary", "Contemporary art", q("Contemporary art is art of what?", "the present time", ["only ancient caves", "only medieval castles", "only one decade in 1800"])),
            ("installation", "Installation art", q("Installation art is often made for a specific what?", "space", ["password", "fraction", "bus number"])),
            ("portfolio", "Art portfolio", q("A portfolio is a collection of an artist's what?", "work", ["passwords", "bus tickets", "lunch menus"])),
            ("critique", "Formal critique", q("A critique should include evidence from the what?", "artwork", ["rumor only", "artist's shoe size", "frame price only"])),
            ("public-art", "Public art", q("A mural on a city wall is an example of what?", "public art", ["private diary", "tax form", "lab report"])),
            ("design-thinking", "Design process", q("The design process often starts with what?", "a problem or need", ["a finished poster always", "a random color only", "a closed museum"])),
            ("art-history-method", "Art history methods", q("Art historians study style, context, and what?", "meaning", ["only frame nails", "only wall color", "only ticket price"])),
        ],
    },
    "music": {
        "early": [
            ("beat", "Beat", q("The steady pulse of music is the what?", "beat", ["title", "cover", "ticket"])),
            ("loud-soft", "Loud and soft", q("The opposite of loud is what?", "soft", ["fast", "high", "long"])),
            ("fast-slow", "Fast and slow", q("Tempo tells how what the music is?", "fast or slow", ["loud or quiet only", "high or low only", "old or new only"])),
            ("high-low", "High and low pitch", q("A bird's tweet is usually what pitch?", "high", ["low", "silent", "square"])),
            ("sing", "Singing", q("When you sing, you use your what?", "voice", ["elbow only", "shoe", "backpack"])),
            ("instruments-family", "Instrument families intro", q("A drum is which kind of instrument?", "percussion", ["string only", "brass only", "woodwind only"])),
            ("listen", "Listening", q("To hear the music clearly, you should do what?", "listen", ["shout", "cover both ears always", "leave the beat"])),
            ("rhythm-pattern", "Rhythm patterns", q("Clap-clap-pause is a what?", "rhythm pattern", ["map key", "fraction", "habitat"])),
        ],
        "upper": [
            ("notes", "Note names", q("The musical alphabet starts with which letter?", "A", ["H", "Z", "Q"])),
            ("staff", "Staff", q("Music is often written on a staff with how many lines?", "5", ["3", "4", "8"])),
            ("treble", "Treble clef", q("The curly clef used for higher notes is the what?", "treble clef", ["bass clef", "rest", "bar line"])),
            ("rest", "Rests", q("A rest in music means what?", "silence", ["the loudest note", "the fastest tempo", "the last page"])),
            ("melody", "Melody", q("The main tune of a song is the what?", "melody", ["harmony only", "ticket", "stage"])),
            ("harmony", "Harmony intro", q("Harmony happens when notes sound how?", "together", ["never", "only silently", "only as titles"])),
            ("orchestra", "Orchestra", q("A large group playing classical instruments is an what?", "orchestra", ["choir only", "jury", "team of maps"])),
            ("composer", "Composer", q("A person who writes music is a what?", "composer", ["conductor only", "usher", "ticket seller"])),
        ],
        "middle": [
            ("scales", "Major scale intro", q("A major scale has how many different letter names before repeating?", "7", ["5", "8", "12 as letters"])),
            ("intervals", "Intervals", q("The distance between two pitches is an what?", "interval", ["tempo", "dynamic", "lyric"])),
            ("keys", "Key signatures intro", q("A key signature tells which notes are what?", "sharp or flat", ["loud or soft only", "fast or slow only", "sung or spoken only"])),
            ("form", "Musical form", q("ABA form returns to which section?", "A", ["C", "D", "Z"])),
            ("dynamics", "Dynamics", q("Piano in music means play how?", "softly", ["loudly", "quickly", "slowly"])),
            ("conductor", "Conductor", q("A conductor leads the what?", "ensemble", ["audience tickets", "instrument factory", "music store"])),
            ("world-music", "World music", q("Music from different cultures often uses different what?", "instruments and scales", ["only English titles", "only one drum", "only silence"])),
            ("notation-rhythm", "Rhythm notation", q("A quarter note usually lasts how many beats in 4/4?", "1", ["2", "4", "1/2"])),
        ],
        "early-high": [
            ("chords", "Chords", q("Three or more notes played together form a what?", "chord", ["rest", "clef", "bar line"])),
            ("harmony-prog", "Chord progressions", q("I-IV-V is an example of a what?", "chord progression", ["scale only", "tempo marking", "instrument name"])),
            ("timbre", "Timbre", q("Timbre is the what of a sound?", "tone color", ["loudness only", "speed only", "pitch only"])),
            ("meter", "Meter", q("4/4 time has how many beats per measure?", "4", ["3", "2", "6"])),
            ("genre", "Musical genres", q("Jazz, rock, and classical are examples of what?", "genres", ["clefs", "rests", "keys only as metal"])),
            ("improvisation", "Improvisation", q("Improvising means making music how?", "in the moment", ["only from a printed test", "only silently", "only by copying one note forever"])),
            ("acoustics", "Sound waves intro", q("Higher pitch usually means a higher what?", "frequency", ["volume only", "tempo only", "lyric count"])),
            ("music-history", "Music history periods", q("Bach is associated with which period?", "Baroque", ["Romantic only as a nickname", "Hip-hop", "Disco"])),
        ],
        "late-high": [
            ("voice-leading", "Voice leading intro", q("Voice leading is about how musical lines do what?", "move from note to note", ["buy tickets", "tune drums only", "print posters"])),
            ("modulation", "Modulation intro", q("Changing key in a piece is called what?", "modulation", ["syncopation only", "unison only", "rest"])),
            ("counterpoint", "Counterpoint intro", q("Counterpoint combines independent what?", "melodies", ["tickets", "programs", "chairs"])),
            ("score-read", "Reading a score", q("A full score shows parts for which players?", "all the performers", ["only the audience", "only the ushers", "only the composer as a child"])),
            ("music-tech", "Music technology", q("MIDI is used to send what?", "musical performance data", ["only lyrics as email", "only ticket sales", "only stage lights always"])),
            ("ethnomusicology", "Music and culture", q("Studying music in cultural context is part of what?", "ethnomusicology", ["cartography", "geometry only", "spelling"])),
            ("copyright-music", "Music copyright", q("A recorded song is usually protected by what?", "copyright", ["gravity", "tempo", "meter"])),
            ("aesthetics", "Musical aesthetics", q("Judging the beauty or expression of music is part of what?", "aesthetics", ["accounting only", "cartography", "spelling"])),
        ],
    },
    "pe": {
        "early": [
            ("run-jump", "Locomotor skills", q("Hopping on one foot is a kind of what?", "jump", ["throw", "catch", "kick"])),
            ("throw-catch", "Throw and catch", q("To catch a ball, you use your what?", "hands", ["feet only", "elbows only", "knees only"])),
            ("stretch", "Warm-up stretch", q("Stretching before activity helps prevent what?", "injury", ["sleep", "hunger only", "thirst only"])),
            ("rules", "Game rules", q("Rules in a game help keep play what?", "fair and safe", ["secret", "unfair", "silent forever"])),
            ("team", "Teamwork", q("Passing the ball to a teammate is an example of what?", "teamwork", ["hiding", "quitting", "ignoring"])),
            ("playground", "Playground safety", q("On playground equipment, you should do what?", "take turns and watch others", ["push", "jump off high bars blindly", "run with eyes closed"])),
            ("water-break", "Water during activity", q("During exercise you should drink what?", "water", ["soda only", "energy drinks", "syrup"])),
            ("helmet", "Helmet safety", q("Wear a helmet when riding a what?", "bike", ["couch", "desk", "bed"])),
        ],
        "upper": [
            ("fitness", "Fitness components intro", q("Running a lap mainly builds what?", "endurance", ["eyesight only", "hearing only", "taste"])),
            ("sportsmanship", "Sportsmanship", q("Shaking hands after a game shows what?", "sportsmanship", ["cheating", "giving up", "ignoring rules"])),
            ("offense-defense", "Offense and defense", q("Trying to score is part of what?", "offense", ["defense only", "timeout only", "bench only"])),
            ("target-games", "Target games", q("Bowling is an example of a what game?", "target", ["invasion only", "net only", "striking only as baseball"])),
            ("net-games", "Net games", q("Volleyball is usually played over a what?", "net", ["goal only", "hole", "track"])),
            ("flexibility", "Flexibility", q("Being able to stretch comfortably shows what?", "flexibility", ["speed only", "power only", "reaction only"])),
            ("heart-rate", "Heart rate", q("Exercise usually makes heart rate do what?", "increase", ["stop", "stay exactly the same always", "become zero"])),
            ("sun-pe", "Outdoor safety", q("On a hot day outdoors, you should do what?", "drink water and rest", ["skip water", "wear heavy coats", "ignore dizziness"])),
        ],
        "middle": [
            ("fitt", "FITT principle", q("FITT stands for frequency, intensity, time, and what?", "type", ["taste", "title", "team color"])),
            ("invasion", "Invasion games", q("Soccer is an example of what kind of game?", "invasion", ["target only", "net only", "striking only"])),
            ("striking", "Striking games", q("Baseball is an example of a what game?", "striking", ["net only", "target only as bowling", "dance only"])),
            ("training-zones", "Training effort", q("A moderate jog should let you still do what?", "talk in short sentences", ["sprint blindly", "hold your breath", "skip water"])),
            ("injury-rice", "RICE intro", q("RICE for minor injuries includes rest, ice, compression, and what?", "elevation", ["running", "heat always first", "ignoring"])),
            ("concussion", "Concussion awareness", q("After a hard hit to the head, you should do what?", "stop and tell an adult", ["keep playing immediately", "hide it", "shake it off always"])),
            ("fair-play", "Fair play", q("Cheating in a game is against what?", "fair play", ["practice", "warm-up", "hydration"])),
            ("lifelong", "Lifelong activity", q("Walking and swimming can be what kind of activities?", "lifelong", ["only for one day", "unsafe always", "not exercise"])),
        ],
        "early-high": [
            ("overload", "Progressive overload", q("To get stronger, training should gradually do what?", "increase challenge", ["stay identical forever", "stop completely", "ignore rest"])),
            ("anaerobic", "Aerobic vs anaerobic", q("A long jog is mainly what kind of exercise?", "aerobic", ["anaerobic only", "static only", "none"])),
            ("tactics", "Game tactics", q("Creating space for a teammate is a kind of what?", "tactic", ["foul always", "timeout snack", "uniform color"])),
            ("officiating", "Rules and officials", q("A referee's job is to do what?", "enforce rules", ["play for one team", "sell tickets", "ignore fouls"])),
            ("nutrition-sport", "Fuel for activity", q("Before a long practice, a useful fuel is what?", "a balanced meal or snack", ["only candy", "only soda", "nothing all day"])),
            ("recovery", "Recovery", q("Sleep and rest help the body do what after training?", "recover", ["skip adaptation", "lose all fitness instantly", "ignore injury"])),
            ("inclusion", "Inclusive play", q("Adapting a game so more people can join is called what?", "inclusion", ["exclusion", "cheating", "benching everyone"])),
            ("emergency-pe", "Field emergencies", q("If a player collapses, the first step is to do what?", "get adult help / call emergency services", ["give random medicine", "leave them alone", "post a video first"])),
        ],
        "late-high": [
            ("periodization", "Training cycles", q("Periodization organizes training into what?", "planned cycles", ["random dares", "one endless max day", "no rest ever"])),
            ("vo2", "Cardiorespiratory fitness", q("VO2 max is a measure of what?", "aerobic fitness", ["flexibility only", "balance only", "reaction only"])),
            ("biomechanics", "Movement basics", q("Good sprint form includes driving the what?", "arms and legs", ["only the head", "only the fingers", "only the hips locked"])),
            ("ethics-sport", "Sport ethics", q("Using banned drugs to cheat is called what?", "doping", ["training", "recovery", "scouting"])),
            ("leadership", "Team leadership", q("A captain should model what?", "effort and respect", ["blame only", "rule breaking", "exclusion"])),
            ("risk-assess", "Risk assessment", q("Before outdoor adventure, a group should check what?", "weather and hazards", ["only shoe color", "only snacks brands", "only playlist"])),
            ("career-pe", "Fitness careers", q("A person who designs exercise plans is often a what?", "trainer or coach", ["referee of spelling", "mapmaker only", "composer only"])),
            ("community-health", "Community activity", q("Parks and trails support what?", "community physical activity", ["only indoor tests", "only sitting", "only screen time"])),
        ],
    },
    "language": {
        "early": [
            ("hello", "Greetings", q("A common Spanish greeting is what?", "hola", ["adiós", "gracias", "por favor"])),
            ("numbers-10", "Numbers 1–10", q("In Spanish, 'dos' means what?", "2", ["1", "3", "10"])),
            ("colors", "Colors", q("In Spanish, 'rojo' means what?", "red", ["blue", "green", "yellow"])),
            ("family", "Family words", q("In Spanish, 'madre' means what?", "mother", ["father", "sister", "brother"])),
            ("please-thanks", "Please and thank you", q("In Spanish, 'gracias' means what?", "thank you", ["please", "hello", "goodbye"])),
            ("animals", "Animal names", q("In Spanish, 'gato' means what?", "cat", ["dog", "bird", "fish"])),
            ("days", "Days of the week", q("In Spanish, 'lunes' means what?", "Monday", ["Sunday", "Friday", "Saturday"])),
            ("classroom", "Classroom objects", q("In Spanish, 'libro' means what?", "book", ["pencil", "desk", "door"])),
        ],
        "upper": [
            ("alphabet", "Alphabet and sounds", q("Spanish 'll' is traditionally taught as a sound similar to what in English?", "y", ["k", "z only", "w"])),
            ("present-ser", "Ser vs estar intro", q("In Spanish, 'yo soy' uses which verb?", "ser", ["estar", "tener", "ir"])),
            ("articles", "Gendered articles", q("The Spanish article for a masculine singular noun is often what?", "el", ["la", "los only", "las only"])),
            ("questions", "Question words", q("In Spanish, 'dónde' means what?", "where", ["who", "when", "why"])),
            ("food", "Food words", q("In Spanish, 'agua' means what?", "water", ["bread", "milk", "apple"])),
            ("weather", "Weather phrases", q("In Spanish, 'hace sol' means what?", "it is sunny", ["it is raining", "it is snowing", "it is windy"])),
            ("time-lang", "Telling time", q("In Spanish, '¿Qué hora es?' asks what?", "what time is it", ["where are you", "how old are you", "what is your name"])),
            ("polite", "Polite requests", q("In Spanish, 'por favor' means what?", "please", ["thank you", "excuse me only", "goodbye"])),
        ],
        "middle": [
            ("present-regular", "Regular present tense", q("For -ar verbs in Spanish, the yo form often ends in what?", "-o", ["-as", "-an", "-amos"])),
            ("irregular-tener", "Tener", q("In Spanish, 'tengo' means what?", "I have", ["I am", "I go", "I eat"])),
            ("near-future", "Ir a + infinitive", q("'Voy a estudiar' means what?", "I am going to study", ["I studied", "I study yesterday", "I will have studied"])),
            ("preterite-intro", "Past tense intro", q("A completed past action in Spanish often uses which tense?", "preterite", ["future only", "imperative only", "infinitive only"])),
            ("adjectives-agree", "Adjective agreement", q("Spanish adjectives usually agree with the noun in what?", "gender and number", ["only color", "only size", "only spelling in English"])),
            ("comparatives", "Comparatives", q("In Spanish, 'más grande que' means what?", "bigger than", ["smaller than", "as small as", "the smallest"])),
            ("culture-geo", "Spanish-speaking places", q("Which country is Spanish-speaking?", "Mexico", ["Japan", "Germany", "Egypt"])),
            ("reading-cognates", "Cognates", q("Spanish 'familia' is a cognate of which English word?", "family", ["famous", "famine", "fabric"])),
        ],
        "early-high": [
            ("imperfect", "Imperfect tense", q("The imperfect tense often describes what?", "ongoing or habitual past", ["only future plans", "only commands", "only nouns"])),
            ("preterite-imperfect", "Preterite vs imperfect", q("A single completed past action is usually which tense?", "preterite", ["imperfect always", "future", "conditional only"])),
            ("direct-object", "Direct object pronouns", q("In Spanish, 'lo' can mean what?", "him/it", ["we", "they", "you all"])),
            ("reflexive", "Reflexive verbs", q("'Me levanto' means what?", "I get up", ["I sit down forever", "I eat", "I run a company"])),
            ("commands", "Informal commands", q("A command tells someone to do what?", "something", ["nothing ever", "a past story only", "a math proof"])),
            ("subjunctive-intro", "Subjunctive intro", q("The subjunctive often appears after expressions of what?", "wish or doubt", ["only clock time", "only shoe size", "only map scale"])),
            ("reading-short", "Short authentic phrases", q("'Está lloviendo' means what?", "it is raining", ["it is sunny", "it is snowing", "it is windy"])),
            ("culture-fest", "Cultural celebrations", q("Día de los Muertos is associated with which country?", "Mexico", ["Japan", "Norway", "Egypt"])),
        ],
        "late-high": [
            ("future", "Future tense", q("In Spanish, 'hablaré' means what?", "I will speak", ["I spoke", "I speak now", "speak!"])),
            ("conditional", "Conditional", q("'Yo hablaría' means what?", "I would speak", ["I will speak", "I spoke", "I am speaking"])),
            ("perfect", "Present perfect", q("'He comido' means what?", "I have eaten", ["I will eat", "I eat", "eat!"])),
            ("relative", "Relative pronouns", q("In Spanish, 'que' often means what?", "that/which", ["never", "always yesterday", "only hello"])),
            ("passive-se", "Passive se intro", q("'Se habla español' means what?", "Spanish is spoken", ["I speak English", "they ate", "do not speak"])),
            ("literary-past", "Narrating in the past", q("Stories often mix preterite and what other past tense?", "imperfect", ["only future", "only imperative", "only infinitive"])),
            ("idioms", "Common idioms", q("'Tener hambre' means what?", "to be hungry", ["to be late", "to be cold as weather", "to be 10 years old"])),
            ("ap-themes", "Interpersonal communication", q("A conversation in the target language should aim to do what?", "exchange meaning", ["only translate word-for-word silently", "avoid listening", "ignore the other person"])),
        ],
    },
    "civics": {
        "early": [
            ("rules", "Classroom and community rules", q("Rules help a group stay what?", "safe and fair", ["confused", "unsafe", "unfair"])),
            ("vote-intro", "Voting intro", q("A vote is a way to do what?", "make a group choice", ["hide a choice", "skip a choice", "erase a choice"])),
            ("symbols", "National symbols", q("The U.S. flag has how many stripes?", "13", ["50", "7", "10"])),
            ("leaders", "Local leaders", q("The leader of a city is often called the what?", "mayor", ["principal of a country", "coach of Earth", "pilot of a state"])),
            ("tax-intro", "Taxes intro", q("Taxes help pay for public things like what?", "schools and roads", ["only toys", "only candy", "only games"])),
            ("volunteer", "Helping the community", q("Helping without pay is called what?", "volunteering", ["taxing", "voting only", "campaigning only"])),
            ("fairness", "Fairness", q("Treating people by the same rules is called what?", "fairness", ["cheating", "favoritism", "hiding"])),
            ("jobs-money", "Earning and spending", q("Money you receive for work is called what?", "income or wages", ["a continent", "a habitat", "a verb"])),
        ],
        "upper": [
            ("constitution-intro", "Constitution intro", q("The U.S. Constitution created the plan of what?", "government", ["weather", "sports", "recipes"])),
            ("bill-rights", "Bill of Rights", q("The first ten amendments are called the what?", "Bill of Rights", ["Declaration only", "Articles of gym", "Mayflower menu"])),
            ("three-branches", "Three branches", q("The president leads which branch?", "executive", ["legislative", "judicial", "school"])),
            ("checks", "Checks and balances", q("Checks and balances keep one branch from doing what?", "becoming too powerful", ["meeting", "voting at all", "existing"])),
            ("elections", "Elections", q("In a democracy, leaders are usually chosen by what?", "elections", ["lottery of pets", "weather", "sports scores"])),
            ("goods-services", "Producers and consumers", q("A person who buys goods is a what?", "consumer", ["producer only", "mayor", "judge"])),
            ("scarcity", "Scarcity", q("Scarcity means there is not enough of something for what?", "everyone's wants", ["one person's lunch only", "a single rock", "a silent room"])),
            ("save-spend", "Saving and spending", q("Putting money aside for later is called what?", "saving", ["taxing", "importing", "vetoing"])),
        ],
        "middle": [
            ("federalism", "Federalism", q("Power divided between national and state governments is called what?", "federalism", ["monarchy", "anarchy", "dictatorship"])),
            ("amendment", "Amending the Constitution", q("A change to the Constitution is an what?", "amendment", ["veto only", "treaty only", "census"])),
            ("courts", "Court system intro", q("The highest U.S. court is the what?", "Supreme Court", ["Congress", "White House", "city hall"])),
            ("civil-criminal", "Civil vs criminal law", q("A case about a broken contract is usually what kind of law?", "civil", ["criminal", "military drill", "sports"])),
            ("market", "Supply and demand", q("If demand rises and supply stays the same, price tends to do what?", "rise", ["fall always", "stay zero", "disappear"])),
            ("opportunity-cost", "Opportunity cost", q("The next-best choice you give up is the what?", "opportunity cost", ["tax refund", "interest rate only", "GDP"])),
            ("media-civic", "News and sources", q("Before sharing news, you should check the what?", "source", ["font", "page color", "headline length only"])),
            ("rights-resp", "Rights and responsibilities", q("Freedom of speech comes with a responsibility not to do what?", "harm others with threats or lies that break the law", ["speak at all", "vote", "read"])),
        ],
        "early-high": [
            ("declaration", "Declaration of Independence", q("The Declaration of Independence says people have unalienable rights including life, liberty, and what?", "pursuit of happiness", ["unlimited money", "silence", "a title"])),
            ("articles-preamble", "Preamble", q("The Preamble begins with which words?", "We the People", ["Four score", "When in the course", "I have a dream"])),
            ("electoral", "Electoral college intro", q("U.S. presidents are formally elected by the what?", "Electoral College", ["Supreme Court", "United Nations", "state governors as a group only"])),
            ("interest-groups", "Interest groups", q("A group that tries to influence policy is an what?", "interest group", ["jury", "census block", "tax bracket"])),
            ("fiscal-monetary", "Fiscal vs monetary", q("The Federal Reserve mainly handles which policy?", "monetary", ["fiscal only as Congress", "school lunch", "zoning only"])),
            ("gdp", "GDP", q("GDP measures the value of what?", "goods and services produced", ["only rainfall", "only population names", "only sports wins"])),
            ("trade", "Trade and specialization", q("Countries trade because they do not all produce the same what?", "goods efficiently", ["weather", "languages only", "flags only"])),
            ("civil-liberties", "Civil liberties", q("Due process protects people from unfair loss of what?", "life, liberty, or property", ["homework", "a sports game", "a nickname"])),
        ],
        "late-high": [
            ("judicial-review", "Judicial review", q("Marbury v. Madison established what?", "judicial review", ["the income tax", "women's suffrage", "the draft"])),
            ("federal-budget", "Federal budget", q("When spending exceeds revenue, the government has a what?", "deficit", ["surplus", "tariff", "census"])),
            ("comparative-gov", "Democracy vs authoritarian", q("In a democracy, government power comes from whom?", "the people", ["one unelected ruler always", "the weather", "a sports league"])),
            ("foreign-policy", "Foreign policy", q("Treaties are agreements between what?", "countries", ["only two cities in one state", "only sports teams", "only companies always"])),
            ("civil-rights-law", "Civil rights law", q("The Civil Rights Act of 1964 banned discrimination in many areas based on race and what?", "other protected traits", ["shoe size only", "favorite color only", "zip code only"])),
            ("macro-indicators", "Inflation and unemployment", q("A general rise in prices is called what?", "inflation", ["deflation", "recession only as a synonym", "surplus"])),
            ("public-goods", "Public goods", q("National defense is often cited as a what?", "public good", ["private snack", "club jersey", "personal diary"])),
            ("civic-participation", "Civic participation", q("Besides voting, citizens can participate by doing what?", "contacting officials or volunteering", ["ignoring all public issues", "avoiding facts", "spreading rumors only"])),
        ],
    },
}


def all_subject_bank():
    out = {}
    out.update(BANK)
    out.update(MORE)
    return out


def pack_id(subject: str, band: str) -> str:
    if subject == "math" and band == "early":
        return "math-early"
    return f"{subject}-{band}"


def existing_packs():
    return [
        {
            "id": "first-touch",
            "title": "First Touch",
            "subject": "readiness",
            "band": "toddler",
            "ageMin": 1,
            "ageMax": 3,
            "difficultyRank": 1,
            "next": "early-ready",
            "prev": None,
            "mix": ["early-ready"],
            "formats": ["choice"],
            "bundled": True,
            "coverageRequired": False,
            "topics": [
                {"id": "match-same", "title": "Match the same picture"},
                {"id": "colors", "title": "Colors"},
                {"id": "shapes", "title": "Shapes"},
                {"id": "animals", "title": "Animals"},
                {"id": "count-1-3", "title": "Count 1 to 3"},
                {"id": "size", "title": "Big and little"},
            ],
        },
        {
            "id": "early-ready",
            "title": "Early Ready",
            "subject": "readiness",
            "band": "preschool",
            "ageMin": 3,
            "ageMax": 5,
            "difficultyRank": 3,
            "next": "first-access",
            "prev": "first-touch",
            "mix": ["first-touch", "first-access"],
            "formats": ["choice"],
            "bundled": True,
            "coverageRequired": False,
            "topics": [
                {"id": "count-1-3-ready", "title": "Count 1 to 3"},
                {"id": "opposites", "title": "Opposites"},
                {"id": "yes-no", "title": "Yes and no world facts"},
                {"id": "more-less", "title": "More and less"},
                {"id": "numerals", "title": "Find the numeral"},
            ],
        },
        {
            "id": "first-access",
            "title": "First Access",
            "subject": "readiness",
            "band": "early-grades",
            "ageMin": 5,
            "ageMax": 8,
            "difficultyRank": 10,
            "next": "basic-math",
            "prev": "early-ready",
            "mix": ["basic-math"],
            "formats": ["choice", "equation", "true_false"],
            "bundled": True,
            "coverageRequired": False,
            "topics": [
                {"id": "sequences", "title": "What comes next"},
                {"id": "letters", "title": "Letter sequences"},
                {"id": "pad", "title": "Pad entry"},
            ],
        },
        {
            "id": "basic-math",
            "title": "Basic Math",
            "subject": "math",
            "band": "early",
            "ageMin": 5,
            "ageMax": 8,
            "difficultyRank": 20,
            "next": "math-upper",
            "prev": "first-access",
            "mix": ["first-access", "math-upper"],
            "formats": ["choice", "equation", "true_false"],
            "bundled": True,
            "coverageRequired": False,
            "topics": [
                {"id": "add-within-10", "title": "Addition within 10"},
                {"id": "subtract-within-10", "title": "Subtraction within 10"},
                {"id": "multiply-intro", "title": "Light multiplication"},
            ],
        },
    ]


def ladder_packs():
    bank = all_subject_bank()
    packs = []
    rank = 30
    for subject, subject_title in SUBJECTS:
        prev_id = "basic-math" if subject == "math" else None
        bands = BANDS if subject != "math" else [b for b in BANDS if b[0] != "early"]
        ids = []
        for band, age_min, age_max, band_title in bands:
            pid = pack_id(subject, band)
            ids.append((pid, band, age_min, age_max, band_title))
        for i, (pid, band, age_min, age_max, band_title) in enumerate(ids):
            nxt = ids[i + 1][0] if i + 1 < len(ids) else None
            prv = ids[i - 1][0] if i > 0 else prev_id
            topics_raw = bank[subject][band]
            packs.append(
                {
                    "id": pid,
                    "title": f"{subject_title}: {band_title}",
                    "subject": subject,
                    "band": band,
                    "ageMin": age_min,
                    "ageMax": age_max,
                    "difficultyRank": rank,
                    "next": nxt,
                    "prev": prv,
                    "mix": [x for x in [prv, nxt] if x],
                    "formats": ["choice", "true_false"] if subject != "math" else ["choice", "true_false", "equation"],
                    "bundled": False,
                    "coverageRequired": True,
                    "topics": [{"id": t[0], "title": t[1], "ask": t[2]} for t in topics_raw],
                    "visual": subject in ("science", "social", "arts") and band in ("early", "upper"),
                }
            )
            rank += 1
    return packs


def catalog_doc():
    packs = existing_packs() + ladder_packs()
    # drop ask payloads from catalog
    slim = []
    for p in packs:
        row = {k: v for k, v in p.items() if k != "visual"}
        row["topics"] = [{"id": t["id"], "title": t["title"]} for t in p["topics"]]
        row["status"] = "testing"
        row["disclaimer"] = DISCLAIMER
        slim.append(row)
    return {
        "schema": "quizgate.curriculum.catalog.v1",
        "goal": (
            "Cover obvious, generally taught school topics through age 18 so "
            "QuizGate practice can support public-school competitiveness and "
            "standardized-test readiness. Topic coverage, not exhaustive content. "
            "If a topic's school status is unclear, leave it out."
        ),
        "status": "testing",
        "disclaimer": DISCLAIMER,
        "overlapRules": [
            "Each topic id is owned by one pack.",
            "A pack may not list a topic owned by another pack.",
            "next/prev form subject ladders and must be reciprocal.",
            "Do not silently change an existing device's active pack.",
        ],
        "packs": slim,
    }


def write_pack(pack: dict) -> None:
    if not pack.get("coverageRequired"):
        return
    d = ROOT / pack["id"]
    d.mkdir(parents=True, exist_ok=True)
    items = []
    visual_name = None
    if pack.get("visual"):
        visual_name = write_visual(d, pack["id"])
    for i, topic in enumerate(pack["topics"]):
        ask = topic["ask"]
        level = min(3, i // 2)
        item = {
            "id": f"{pack['id']}.{topic['id']}",
            "tier": "T",
            "skills": [topic["id"]],
            "type": "math" if pack["subject"] == "math" and ask.get("symbolic") else "world",
            "spoken": ask["spoken"],
            "symbolic": ask.get("symbolic") or "",
            "promptMedia": f"media:{visual_name}" if visual_name and i == 0 else None,
            "choices": ask["choices"],
            "correct": ask["correct"],
            "formats": ["choice"],
            "weight": 1,
            "level": level,
        }
        if item["type"] == "math" and not item["symbolic"]:
            item["symbolic"] = ask["correct"]
        items.append(item)
    curriculum = {
        "id": pack["id"],
        "title": pack["title"],
        "tiers": [{"id": "T", "label": pack["title"], "ageMin": pack["ageMin"], "ageMax": pack["ageMax"]}],
        "roundSize": 1,
        "earnMinutesPerCorrect": 2,
        "wrongBehavior": "disable",
        "consolingUnlock": True,
        "maxWrong": 3,
        "wrongChoiceLockMs": 1600,
        "status": "testing",
        "items": items,
    }
    manifest = {
        "id": pack["id"],
        "title": pack["title"],
        "ageMin": pack["ageMin"],
        "ageMax": pack["ageMax"],
        "difficultyRank": pack["difficultyRank"],
        "next": pack["next"],
        "prev": pack["prev"],
        "locale": "en",
        "version": 1,
        "minAppVersion": 1,
        "bundled": False,
        "status": "testing",
        "description": f"{DISCLAIMER} Ages {pack['ageMin']}–{pack['ageMax']}. {pack['title']}.",
        "contentSha256": "",
        "sizeBytes": 0,
    }
    (d / "curriculum.json").write_text(json.dumps(curriculum, indent=2) + "\n")
    (d / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (d / "SIGNATURE").write_text("UNSIGNED-BUNDLED\n")


def write_visual(pack_dir: Path, pack_id: str) -> str:
    media = pack_dir / "media"
    media.mkdir(parents=True, exist_ok=True)
    svg_name = "topic.svg"
    webp_name = "topic.webp"
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">'
        '<rect width="256" height="256" rx="24" fill="#F4F1E8"/>'
        '<circle cx="128" cy="118" r="54" fill="#3D7EA6"/>'
        '<text x="128" y="210" text-anchor="middle" font-size="20" fill="#1F2A33">'
        + pack_id
        + "</text></svg>\n"
    )
    (media / svg_name).write_text(svg)
    try:
        from PIL import Image, ImageDraw

        im = Image.new("RGB", (256, 256), "#F4F1E8")
        dr = ImageDraw.Draw(im)
        dr.ellipse((74, 64, 182, 172), fill="#3D7EA6")
        im.save(media / webp_name, "WEBP", quality=60, method=6)
    except Exception:
        # Tablet loader prefers webp/png; keep svg for web even if Pillow is missing.
        pass
    return webp_name if (media / webp_name).is_file() else svg_name


def main() -> None:
    catalog = catalog_doc()
    (ROOT / "catalog.json").write_text(json.dumps(catalog, indent=2) + "\n")
    live = {p["id"]: p for p in ladder_packs()}
    for pack in live.values():
        write_pack(pack)
    print(f"wrote catalog packs={len(catalog['packs'])} generated={len(live)}")


if __name__ == "__main__":
    main()
