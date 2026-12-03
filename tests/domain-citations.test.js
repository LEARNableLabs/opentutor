/**
 * The wrong books the content audit confirmed in four shipped domains (#301, docs/content-audit.md).
 * Offline: each claim was checked by hand against the indexes, and this keeps it from coming back.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const DOMAINS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'tutor', 'domains');
const read = (domain, file) => fs.readFileSync(path.join(DOMAINS, domain, file), 'utf8');
const everyFile = (domain) => fs.readdirSync(path.join(DOMAINS, domain)).map((f) => read(domain, f)).join('\n');

// Matched per line, so a title and an author that are each fine elsewhere don't trip the check.
const WRONG = {
  glaciology: [/The Physics of Glaciers\b.*\bHooke/i],
  'eastern-philosophy': [/Sharf\b.*["“*]Buddhist Modernism["”*]/i],
  'stained-glass': [
    /The Complete Book of Stained Glass/i,
    /Advanced Stained Glass Techniques/i,
    /The Ultimate Guide to Lead Came/i,
    /\bThe Art of Stained Glass\b/i,
    /Tiffany's Glass Mosaics.*Duncan/i,
  ],
  // "How to Carve Leather" is the real title; "Carving Leather" is not one.
  leathercraft: [/(\*\*|["“*])Carving Leather\b/i, /How to Dye Leather|Gronski/i],
};

const CORRECTED = [
  ['glaciology', ['research.md', 'resources.md'], /Principles of Glacier Mechanics.*Hooke.*\(3rd (ed\.|edition)\)/],
  ['eastern-philosophy', ['resources.md'], /Sharf.*"Buddhist Modernism and the Rhetoric of Meditative Experience"/],
  ['stained-glass', ['resources.md'], /The History of Stained Glass: The Art of Light.*Raguin/],
  ['stained-glass', ['resources.md'], /Tiffany's Glass Mosaics.*Conway.*Parrott/],
  ['leathercraft', ['research.md', 'resources.md'], /How to Carve Leather.*Stohlman/],
];

describe('shipped citations confirmed wrong by the audit (#301)', () => {
  it.each(Object.entries(WRONG))('%s no longer makes the wrong claims', (domain, patterns) => {
    const text = everyFile(domain);
    for (const pattern of patterns) expect(text).not.toMatch(pattern);
  });

  it.each(CORRECTED)('%s cites the verified work', (domain, files, pattern) => {
    for (const file of files) expect(read(domain, file)).toMatch(pattern);
  });
});

// Keep the independently verified metadata and the removals from batch 1 (#481) offline.
const BATCH_ONE_CORRECTED = [
  ['acoustics-and-the-physics-of-music', ['resources.md'], /Rossing.*Moore.*Wheeler.*The Science of Sound/],
  ['algebraic-topology', ['research.md', 'resources.md'], /Ghrist.*Homological Algebra and Data/],
  ['ancient-roman-engineering', ['resources.md'], /The Roman Engineers.*Hamey/],
  ['ancient-roman-engineering', ['resources.md'], /Roman Aqueducts and Water Supply.*A\. Trevor Hodge/],
  ['ancient-roman-engineering', ['resources.md'], /Opus Caementicium: Bautechnik der Römer.*Lamprecht/],
  ['animation', ['research.md'], /Disney Animation: The Illusion of Life.*1981/],
  ['archaeoastronomy', ['research.md', 'resources.md'], /Skywatchers.*University of Texas Press/],
  ['archaeoastronomy', ['resources.md'], /utpress\.utexas\.edu\/9780292705029\//],
  ['astrobiology', ['research.md'], /An Introduction to Astrobiology.*Rothery.*Gilmour.*Sephton/],
  ['bonsai', ['research.md', 'resources.md'], /Modern Bonsai Practice.*Larry W\. Morton/],
  ['braille', ['resources.md'], /Tactile Graphics Guidebook.*John L\. Barth/],
  ['cardiology', ['resources.md'], /Guyton and Hall Textbook of Medical Physiology.*John E\. Hall.*Michael E\. Hall/],
  ['cardiology', ['resources.md'], /Berne & Levy Physiology.*Koeppen.*Stanton/],
  ['causal-inference', ['research.md'], /Double\/Debiased Machine Learning for Treatment and Structural Parameters/],
  ['causal-inference', ['research.md'], /Metalearners for Estimating Heterogeneous Treatment Effects Using Machine Learning/],
  ['cellular-automata', ['research.md', 'resources.md'], /Winning Ways for Your Mathematical Plays/],
  ['ceramics-glazing', ['research.md'], /Glazes: Materials, Recipes and Techniques.*Anderson Turner/],
  ['cheese-science', ['resources.md'], /Food Microbiology: Fundamentals and Frontiers.*Doyle.*Diez-Gonzalez.*Hill/],
  ['circus-arts', ['research.md'], /Backstage Handbook.*Paul Carter/],
  ['citizen-science', ['research.md', 'resources.md'], /Participatory Action Research Approaches and Methods: Connecting People, Participation and Place/],
];

// The title is a real book by Satwinder Sehmi (ATypI); only the Massoudy pairing was unsupported.
const MASSOUDY_RHYTHM = /(Rhythm of Writing[^\n]*Massoudy|Massoudy[^\n]*Rhythm of Writing)/i;

const BATCH_ONE_REMOVED = {
  'ancient-roman-engineering': [/Building in the Roman World/],
  aquaculture: [/Ecology of Fishes.*Murphy/],
  braille: [/Exceptional Teaching: A Comprehensive Guide/, /What Do Blind People See\?/],
  calligraphy: [MASSOUDY_RHYTHM, /Structure of Regular Script Characters/],
  'ceramics-glazing': [/Cone 6 Glaze Tests/],
  'circus-arts': [/Flying Apparatus Manual/],
  'cnc-machining': [/CAM Express.*Krar/, /0831134011/],
};

describe('batch 1 shipped citations (#481)', () => {
  it.each(BATCH_ONE_CORRECTED)('%s cites the verified work in %j', (domain, files, pattern) => {
    for (const file of files) expect(read(domain, file)).toMatch(pattern);
  });

  it.each(Object.entries(BATCH_ONE_REMOVED))('%s omits references that could not be identified', (domain, patterns) => {
    const text = everyFile(domain);
    for (const pattern of patterns) expect(text).not.toMatch(pattern);
  });
});

describe('calligraphy Rhythm of Writing guard (#481)', () => {
  it('rejects the Massoudy attribution', () => {
    expect('- Hassan Massoudy, Calligraphy: The Rhythm of Writing (Flammarion, 2010)').toMatch(MASSOUDY_RHYTHM);
  });
  it('allows the correctly attributed Sehmi book', () => {
    expect('- Satwinder Sehmi, Calligraphy: The Rhythm of Writing').not.toMatch(MASSOUDY_RHYTHM);
  });
});

// Batch 2 matched real titles to the wrong authors and editions. Keep each guard
// scoped to the course, file, and attribution confirmed wrong in #481.
const BATCH_TWO_WRONG = [
  ['competitive-rock-climbing', 'resources.md', /\*\*Climbing Technique\*\* by John Kettle/iu],
  ['competitive-rock-climbing', 'resources.md', /Climbing Injuries Solved\*\* by Jared Vagy/iu],
  ['computer-graphics', 'resources.md', /Ray Tracing in One Weekend Series\*\* \(Peter Shirley\)/iu],
  ['constitutional-law', 'resources.md', /Vicki Jackson & Mark Tushnet, \*Comparative Constitutional Law\*\*\* \(Foundation Press, 4th ed\. 2022\)/iu],
  ['constitutional-law', 'resources.md', /Tom Ginsburg & Rosalind Dixon, \*Comparative Constitutional Law\*\*\* \(Edward Elgar, 2nd ed\. 2023\)/iu],
  ['constitutional-law', 'resources.md', /Rosalind Dixon & Tom Ginsburg, "The South African Constitutional Court and Socio-Economic Rights"\*\* \(2011\)/iu],
  ['constitutional-law', 'resources.md', /Amal Sethi, \*Transformative Equality: Making the Indian Constitution Work\*/iu],
  ['demography', 'resources.md', /Weeks, John R\.\*\* — \*Population: An Introduction to Concepts and Issues\* \(13th ed\., 2023\)/iu],
  ['dendrochronology', 'research.md', /"Dendroecology" by Speer/iu],
  ['dendrochronology', 'resources.md', /"Dendroecology: Principles and Practice" by James H\. Speer/iu],
  ['dendrochronology', 'resources.md', /"Principles of Dendrochronology" by Susan L\. Nash/iu],
  ['dendrochronology', 'resources.md', /"Dendrochronology in North America" edited by M\.K\. Hughes/iu],
  ['development-economics', 'resources.md', /"Randomized Evaluations in Development Economics" by Duflo, Glennerster, Kremer/iu],
  ['ecology', 'resources.md', /"Ecology: Concepts and Applications" by Manuel Molles & Anna Sher\*\* \(9th edition, 2023\)/iu],
  ['entomology', 'resources.md', /Peterson Field Guide to Insects of North America\*\* by Donald J\. Borror, Richard E\. White/iu],
  ['environmental-law', 'research.md', /Lazarus & Houck\*\*, \*Environmental Law, Policy, and Economics\*/iu],
  ['environmental-law', 'resources.md', /Lazarus & Houck\*\*, \*Environmental Law, Policy, and Economics\*/iu],
  ['epigenetics', 'resources.md', /Carey, _Epigenetics_ \(Academic Cell, 2021\)/iu],
  ['ethnoastronomy', 'resources.md', /"The Star Atlas Companion" by Philip Simpson/iu],
  ['ethnoastronomy', 'research.md', /"The Star Atlas Companion" \(cultural star lore\)/iu],
  ['ethnoastronomy', 'resources.md', /"Polynesian Navigation and Settlement of the Pacific" by Ben Finney/iu],
  ['film-photography-chemistry', 'research.md', /Alternative Photographic Processes\*\* by Christopherson/iu],
  ['film-photography-chemistry', 'resources.md', /The Chemistry of Photography\*\* by Derek McQuarrie/iu],
  ['food-chemistry', 'resources.md', /LUMAT Journal: "Introduction to Molecular Gastronomy and Its Applications"/iu],
  ['formal-verification', 'resources.md', /MIT 6\.826 Principles of Computer Systems \(Adam Chlipala\)/iu],
  ['fountain-pen-engineering', 'research.md', /"Fountain Pens: A Collector's Guide" by Stuart Schneider/iu],
  ['fountain-pen-engineering', 'resources.md', /"Fountain Pens: A Collector's Guide" by Stuart Schneider/iu],
  ['fractal-geometry', 'research.md', /"Elements of Fractal Geometry and Dynamics" by Pesin & Climenhaga/iu],
  ['fractal-geometry', 'resources.md', /"Elements of Fractal Geometry and Dynamics" by Yakov Pesin & Vaughn Climenhaga/iu],
  ['freediving', 'research.md', /Schagatay E\. \(2009\)\. "Predicting performance in competitive apnoea diving" - Undersea & Hyperbaric Medicine/iu],
  ['freediving', 'research.md', /Lindholm P & Pollock N\. "The Science of Breath-Hold Diving and Surfacing"/iu],
  ['freediving', 'resources.md', /Lindholm P & Pollock N\. "The Science of Breath-Hold Diving and Surfacing"/iu],
  ['freediving', 'resources.md', /West JB\. "Respiratory Physiology: The Essentials" \(10th ed\., 2020\)/iu],
  ['freediving', 'resources.md', /Schagatay E\. "Predicting performance in competitive apnoea diving\." Undersea & Hyperbaric Medicine \(2009\)/iu],
  ['freediving', 'curriculum.json', /"https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/19092328\/"/iu],
  ['handedness-and-laterality', 'resources.md', /Vallortigara, G\. & Rogers, L\.J\. \(2020\)\*\* — \*Lateralized Brain Functions: Methods in Human and Non-Human Species\*/iu],
  ['hema', 'research.md', /"The Art of Longsword Fighting" by Christian Tobler/iu],
  ['hema', 'research.md', /"Joachim Meyer Frei Fechter" by Jeffrey Forgeng/iu],
  ['hema', 'resources.md', /"Joachim Meyer Frei Fechter" translated by Jeffrey Forgeng/iu],
  ['hema', 'resources.md', /"The Art of Longsword Fighting" by Christian Tobler/iu],
  ['history-of-anesthesia', 'resources.md', /"Sixteen Thousand Anesthesias" by Alice Magaw/iu],
  ['history-of-anesthesia', 'resources.md', /"History of Anesthesia" by Bankston and Mackenzie/iu],
  ['history-of-anesthesia', 'resources.md', /"The History of Anesthesiology" by Vandam and Eckenhoff/iu],
  ['history-of-color', 'research.md', /Kassia St\. Clair\*\* — \*The Secret Lives of Color\* \(2016\)/iu],
  ['history-of-color', 'resources.md', /Kassia St\. Clair\*\* — \*The Secret Lives of Color\* \(2016\)/iu],
  ['history-of-photography', 'resources.md', /Naomi Rosenblum, "A World History of Photography"\*\* \(5th ed\., 2015\)/iu],
  ['history-of-spice-trade', 'resources.md', /"The World of the Indian Ocean, 1500-1800" by Om Prakash\*\* \(2014\)/iu],
  ['history-of-spice-trade', 'resources.md', /"The European Spice Trade in the Middle Ages" by Paul Freedman/iu],
  ['history-of-spice-trade', 'curriculum.json', /"https:\/\/eh\.net\/encyclopedia\/the-european-spice-trade-in-the-middle-ages\/"/iu],
  ['history-of-technology', 'research.md', /"Technology and the Good Life\?"\*\* \(Kaplan\)/iu],
  ['hot-sauce-fermentation', 'resources.md', /"Practical Fermentation Guide" by NCHFP/iu],
  ['hydrology', 'resources.md', /Hydrology and Floodplain Analysis\*\* by Philip B\. Bedient, Wayne C\. Huber, and Baxter E\. Vieux \(Pearson, 6th edition 2024\)/iu],
  ['information-retrieval', 'research.md', /"Search Engines: Information Retrieval in Practice"\*\* by Croft, Metzler, and Strohman \(Pearson, 2015\)/iu],
  ['information-retrieval', 'resources.md', /"Search Engines: Information Retrieval in Practice"\*\* by Bruce Croft, Donald Metzler, and Trevor Strohman \(Pearson, 2015\)/iu],
  ['information-theory', 'resources.md', /Scientific American article\*\* by Shannon \(1949\)/iu],
  ['international-law', 'resources.md', /Rhona Smith, "Textbook on International Human Rights" \(9th ed\., Oxford, 2022\)/iu],
  ['law-and-economics', 'resources.md', /Ejan Mackaay & Stéphane Rousseau, "Analysis of Law Through an Economic Lens"/iu],
  ['lichenology', 'research.md', /Introduction to Lichenology\*\* \(Hale 1983\)/iu],
  ['lichenology', 'resources.md', /Introduction to Lichenology\*\* \(Mason E\. Hale, 1983\)/iu],
  ['lichenology', 'resources.md', /Lichens of the North Woods[^\n]*Walewski[^\n]*\n[^\n]*978-0967011486/iu],
  ['lichenology', 'resources.md', /California Lichens\*\* \(Sharnoff, Sharnoff, 2017\)/iu],
  ['lichenology', 'resources.md', /Common Lichens of Northeastern North America\*\* \(Hinds & Hinds, 2007\)/iu],
  ['lucid-dreaming', 'resources.md', /"The Neuroscience of Sleep and Dreams"\*\* edited by Patrick McNamara & Deirdre Barrett \(2012\)/iu],
  ['mathematics-of-voting', 'resources.md', /"Divided We Stand"\*\* by Nolan McCarty, Keith Poole, Howard Rosenthal/iu],
  ['mathematics-of-voting', 'resources.md', /"Fair Allocation of Indivisible Goods" by Procaccia & Wang/iu],
  ['mathematics-of-voting', 'resources.md', /"Participatory Budgeting: A Computational Perspective" by Aziz & Shah/iu],
  ['mathematics-of-voting', 'resources.md', /"Liquid Democracy: An Analysis in Binary Aggregation and Diffusion" by Brill \(2018\)/iu],
  ['measure-theory', 'research.md', /"Measure Theory, Integration, and Hilbert Spaces" by Stein and Shakarchi/iu],
  ['measure-theory', 'resources.md', /"Measure and Integration" by Dietmar A\. Salamon \(2020\)/iu],
  ['medical-imaging', 'research.md', /"Physics of Radiology" by Hendee & Ritenour/iu],
  ['medical-imaging', 'resources.md', /"Physics of Radiology" by Hendee & Ritenour/iu],
  ['medieval-siege-engineering', 'resources.md', /Donald R\. Hill, \*The Book of Knowledge of Ingenious Mechanical Devices\*\*\* \(1973\)/iu],
  ['memory-techniques', 'research.md', /Wozniak, P\.A\. \(1990\)\. "Optimization of learning" \(SuperMemo dissertation\)/iu],
  ['mems-and-microsystems', 'resources.md', /"MEMS and Microsystems: Design, Manufacture, and Nanoscale Engineering" by Tai-Ran Hsu\*\* \(Wiley, 3rd edition 2022\)/iu],
  ['mushroom-cultivation', 'research.md', /Kurtzman, R\.H\. \(1997\)\. "Mushroom Cultivation in the US" \(_Mycologia_\)/iu],
  ['mushroom-identification', 'resources.md', /Mushrooms of the Northeastern United States and Eastern Canada\*\* by Barron/iu],
  ['mushroom-identification', 'resources.md', /Mushrooms of the Upper Midwest\*\* by KUO and Methven/iu],
  ['mushroom-identification', 'resources.md', /Mushrooms of Northeastern North America \(Barron\)/iu],
];

describe('batch 2 shipped citations (#481)', () => {
  it.each(BATCH_TWO_WRONG)('%s %s omits the attribution %s', (domain, file, wrongCitation) => {
    expect(read(domain, file)).not.toMatch(wrongCitation);
  });
});

// Review of #507: a real work with a wrong author or title is corrected, not removed.
const BATCH_TWO_RESTORED = [
  ['environmental-law', 'research.md', /Ashford & Caldart\*\*, \*Environmental Law, Policy, and Economics: Reclaiming the Environmental Agenda\* \(MIT Press, 2008/u],
  ['environmental-law', 'resources.md', /Ashford & Caldart\*\*, \*Environmental Law, Policy, and Economics: Reclaiming the Environmental Agenda\* \(MIT Press, 2008\)/u],
  ['hema', 'resources.md', /The Art of Combat: A German Martial Arts Treatise of 1570[^\n]*Forgeng\*\* \(Palgrave Macmillan, 2006\)/u],
  ['hema', 'research.md', /The Art of Combat: A German Martial Arts Treatise of 1570[^\n]*Forgeng\*\* \(Palgrave Macmillan, 2006\)/u],
  ['information-theory', 'resources.md', /"The Mathematics of Communication" by Warren Weaver\*\*, Scientific American \(July 1949\)/u],
  ['ethnoastronomy', 'resources.md', /Guidebook to the Constellations: Telescopic Sights, Tales, and Myths" by Phil Simpson\*\* \(Springer, 2012\)/u],
  ['ethnoastronomy', 'resources.md', /Voyage of Rediscovery: A Cultural Odyssey through Polynesia" by Ben Finney\*\* \(University of California Press, 1994\)/u],
  ['film-photography-chemistry', 'research.md', /The Book of Alternative Photographic Processes\*\* by Christopher James/u],
  ['law-and-economics', 'resources.md', /Ejan Mackaay, "Law and Economics for Civil Law Systems" \(Edward Elgar, 2013\)/u],
  ['freediving', 'resources.md', /Lindholm P, Pollock NW & Lundgren CEG \(eds\)\. "Breath-hold diving" \(Divers Alert Network, 2006\)/u],
];

describe('batch 2 corrected citations stay in the course (#481)', () => {
  it.each(BATCH_TWO_RESTORED)('%s %s keeps the corrected entry %s', (domain, file, entry) => {
    expect(read(domain, file)).toMatch(entry);
  });
});

// Published records and verified removals from #481 are checked offline.
describe('batch 3 (#481)', () => {
  it.each([
    ["narrative-theory", "resources.md", "**ResearchGate**: \"Time Structure in the Story: Gerard Genette,", "**José Ángel García Landa**: \"Time Structure in the Story: Gerard Genette,"],
    ["narrative-theory", "resources.md", "**Routledge Companion to Narrative Theory** (Brian Richardson, ed.)", "**The Routledge Companion to Narrative Theory** (Paul Dawson and Maria Mäkelä, eds.)"],
    ["neon-sign-fabrication", "resources.md", "\"Scientific Glass Blowing\" by Wheeler and Wheeler", "\"Scientific Glassblowing\" by E. L. Wheeler"],
    ["neuroplasticity", "resources.md", "**Stroke Recovery and Rehabilitation** (2nd ed.) edited by Joel Stein et al. (2020)", "**Stroke Recovery and Rehabilitation** (2nd ed.) edited by Joel Stein et al. (2014)"],
    ["nutrition-science", "research.md", "Gibney et al., \"Introduction to Human Nutrition\"** (3rd ed, 2019)", "Lanham-New, Hill, Gallagher & Vorster (eds.), \"Introduction to Human Nutrition\"** (3rd ed, 2019)"],
    ["nutrition-science", "resources.md", "Gibney, Lanham-New, Cassidy & Vorster, \"Introduction to Human Nutrition\" (3rd edition, 2019)", "Lanham-New, Hill, Gallagher & Vorster (eds.), \"Introduction to Human Nutrition\" (3rd edition, 2019)"],
    ["nutrition-science", "resources.md", "**NCBI Bookshelf — \"Medical Biochemistry\" (4th edition)**", "**NCBI Bookshelf — \"Biochemistry\" (5th edition), by Jeremy M. Berg, John L. Tymoczko, and Lubert Stryer**"],
    ["oceanography", "resources.md", "\"The World-Tides\" by David George Bowers and Emyr Martyn Roberts", "\"Tides: A Very Short Introduction\" by David George Bowers and Emyr Martyn Roberts"],
    ["optical-fiber-communications", "resources.md", "Gerd Keiser, \"Optical Fiber Communications\" (5th edition, McGraw-Hill, 2021)", "Gerd Keiser, \"Optical Fiber Communications\" (5th edition, McGraw-Hill, 2013)"],
    ["optical-illusions", "resources.md", "\"Purves Neuroscience\" edited by Dale Purves et al.", "\"Neuroscience\" edited by Dale Purves et al."],
    ["optics", "resources.md", "Griffiths, _Introduction to Quantum Mechanics_", "Griffiths & Schroeter, _Introduction to Quantum Mechanics_"],
    ["paleontology", "research.md", "**Journals**: *Paleontology*, *Journal of Vertebrate Paleontology*", "**Journals**: *Palaeontology*, *Journal of Vertebrate Paleontology*"],
    ["papermaking", "research.md", "*Hand Papermaking Manual* by Jules Heller", "*Papermaking* by Jules Heller"],
    ["papermaking", "resources.md", "**Hand Papermaking Manual** by Jules Heller (Watson-Guptill, 1997)", "**Papermaking** by Jules Heller (Watson-Guptill, 1978)"],
    ["philosophy-of-language", "resources.md", "Martinich, A.P. & Sosa, D. (eds.) *The Philosophy of Language* (7th ed., Oxford, 2021)", "Martinich, A.P. & Sosa, D. (eds.) *The Philosophy of Language* (6th ed., Oxford, 2013)"],
    ["phycology", "research.md", "Graham, Graham & Wilcox - Algae (3rd Edition, 2016)", "Graham, Graham, Wilcox & Cook - Algae (3rd Edition, 2016)"],
    ["phycology", "research.md", "Lee - Phycology (4th Edition, 2018)", "Lee - Phycology (5th Edition, 2018)"],
    ["phycology", "resources.md", "Algae (3rd Edition, 2016)** by Linda Graham, James Graham, and Lee Wilcox", "Algae (3rd Edition, 2016)** by Linda Graham, James Graham, Lee Wilcox, and Martha E. Cook"],
    ["power-systems", "research.md", "**Electric Energy Systems** by Olle Elgerd", "**Electric Energy Systems Theory: An Introduction** by Olle Elgerd"],
    ["power-systems", "resources.md", "**Electric Energy Systems: Analysis and Operation** by Olle Elgerd", "**Electric Energy Systems Theory: An Introduction** by Olle Elgerd"],
    ["programming-language-theory", "research.md", "**Programming Language Foundations** by Robert Harper", "**Practical Foundations for Programming Languages** by Robert Harper"],
    ["recreational-mathematics", "resources.md", "Elwyn Berlekamp, John Conway, Richard Guy — \"Winning Ways for Your Mathematical Plays\"** (1982, 4 volumes)", "Elwyn Berlekamp, John Conway, Richard Guy — \"Winning Ways for Your Mathematical Plays\"** (1982, 2 volumes)"],
    ["representation-theory", "resources.md", "Etingof et al., \"Introduction to Representation Theory\"** (AMS, 2016)", "Etingof et al., \"Introduction to Representation Theory\"** (AMS, 2011)"],
    ["samurai-arms-and-armor", "resources.md", "\"Japanese Armour: The Complete Guide\"** by Trevor Absolon", "\"Samurai Armour, Volume I: The Japanese Cuirass\"** by Trevor Absolon"],
    ["science-and-technology-studies", "resources.md", "Harry Collins, *Changing Order* (Chicago, 1985)", "Harry Collins, *Changing Order* (Sage, 1985)"],
    ["science-of-coffee", "resources.md", "\"The Effect of Water Composition on Extraction and Sensory Analysis of Coffee\" by Hendon et al.", "\"The Role of Dissolved Cations in Coffee Extraction\" by Hendon et al."],
    ["shorthand-writing", "resources.md", "**Handbook for Teeline Teachers** (NCTJ)", "**Handbook for Teeline Teachers** edited by Harry Butler (1983)"],
    ["shorthand-writing", "resources.md", "**Teeline Fast** (Heinemann, 2002)", "**Teeline Fast** by Ann Dix (Heinemann, 1990)"],
    ["shorthand-writing", "resources.md", "**Teeline Gold: The Course Book** (Heinemann, 2018)", "**Teeline Gold: The Course Book** (Heinemann, 1991, ISBN 9780435453534)"],
    ["signal-processing", "research.md", "**Oppenheim, A. V., & Willsky, A. S.** (1997). *Signals and Systems* (2nd ed.)", "**Oppenheim, A. V., & Willsky, A. S., with S. Hamid Nawab** (1997). *Signals and Systems* (2nd ed.)"],
    ["sociology-of-technology", "curriculum.json", "https://www.jstor.org/stable/3105173", "https://www.jstor.org/stable/j.ctt5vjrsq"],
    ["sociology-of-technology", "resources.md", "Thomas Hughes - \"The Evolution of Large Technical Systems\"", "Thomas Hughes - \"The Evolution of Large Technological Systems\""],
    ["soil-ecology", "research.md", "**Soil Biology and Ecology** — Paul (2014)", "**Soil Microbiology, Ecology and Biochemistry** — Paul (ed., 2014)"],
    ["soil-ecology", "resources.md", "**Soil Biology and Ecology** (Eldor Paul, 2014)", "**Soil Microbiology, Ecology and Biochemistry** (Eldor Paul, ed., 2014)"],
    ["sourdough-science", "research.md", "\"The Sourdough Microflome\" (Minervini et al., 2014)", "\"Ecological parameters influencing microbial diversity and stability of traditional sourdough\" (Minervini et al., 2014)"],
    ["sourdough-science", "research.md", "**\"Bread Science\"** (Corriher, 1997)", "**\"Bread Science: The Chemistry and Craft of Making Bread\"** (Emily Buehler)"],
    ["sourdough-science", "resources.md", "De Vuyst et al. (2009): \"The Sourdough Microflora: Biodiversity and Metabolic Interactions\"", "De Vuyst & Neysens (2005): \"The Sourdough Microflora: Biodiversity and Metabolic Interactions\""],
    ["speleology", "research.md", "\"Introduction to Karst Aquifers\"** by Charles S. Spirakis", "by Eve L. Kuniansky, Charles J. Taylor, John H. Williams, and Frederick Paillet (The Groundwater Project, 2022)"],
    ["taxidermy", "resources.md", "\"Taxidermy: A Complete Manual\" by Gerald J. Grantz", "\"Home Book of Taxidermy and Tanning\" by Gerald J. Grantz"],
    ["tea", "resources.md", "\"Tea: Bioactivity and Therapeutic Potential\"** (Victor R. Preedy, ed.)", "\"Tea: Bioactivity and Therapeutic Potential\"** (Yong-Su Zhen, ed.)"],
    ["tracking-and-trailing", "research.md", "\"A Field Guide to Mammal Tracking in North America\" by James Halfpenny** (2008, Johnson Books)", "\"A Field Guide to Mammal Tracking in North America\" by James Halfpenny** (1986, Johnson Books)"],
    ["tracking-and-trailing", "resources.md", "\"A Field Guide to Mammal Tracking in North America\" by James Halfpenny** (2008, Johnson Books)", "\"A Field Guide to Mammal Tracking in North America\" by James Halfpenny** (1986, Johnson Books)"],
    ["typography", "resources.md", "**Accessible Typography** by Gareth Ford Williams", "**A Guide to Understanding What Makes a Typeface Accessible, and How to Make Informed Decisions** by Gareth Ford Williams"],
    ["viking-navigation", "resources.md", "**Karlsen, Leif K.** (2003). *Secrets of the Viking Navigators: How the Vikings Used Their Amazing Sunstones and Other Techniques to Cross the Open Oceans*", "**Karlsen, Leif K.** (2003). *Secrets of the Viking Navigators: How the Vikings Used Their Amazing Sunstones and Other Techniques to Cross the Open Ocean*"],
  ])('%s/%s corrects %s', (domain, file, wrong, verified) => {
    const citationFile = read(domain, file);
    expect(citationFile).not.toContain(wrong);
    expect(citationFile).toContain(verified);
  });

  it.each([
    ["numismatics", "resources.md", "Brodie, N. *The Destruction and Plunder of Archaeological Heritage* (2002)"],
    ["paleontology", "research.md", "*Life of the Past* (Prothero)"],
    ["papermaking", "research.md", "*The Complete Guide to Papermaking* by Maureen Richardson"],
    ["papermaking", "resources.md", "**The Complete Guide to Papermaking** by Maureen Richardson"],
    ["podcast-storytelling", "research.md", "*Audio Storytelling: Creating Narrative in Sound* by Rick Berry"],
    ["privacy-law", "resources.md", "**Omer Tene & Jules Polonetsky (eds), *The Oxford Handbook of Cyberspace and Data Law***"],
    ["science-of-coffee", "research.md", "\"Volatile Compounds in Coffee: A Review\" (Flament)"],
    ["science-of-coffee", "resources.md", "\"Volatile Compounds in Coffee: A Review\" by Flament"],
    ["sourdough-science", "research.md", "**\"The Art and Science of Sourdough\"** (Suas, 2021)"],
    ["sourdough-science", "resources.md", "**\"The Art and Science of Sourdough\"** (Suas, 2021)"],
    ["sourdough-science", "resources.md", "**Minervini et al. (2014): \"Drivers of Lactobacillus Dynamics in Sourdough\"**"],
    ["speleology", "resources.md", "\"Introduction to Caves and Karst\" by Gary K. Sopper"],
    ["synthetic-biology", "resources.md", "\"Engineering the Biosphere: How Synthetic Biology Can Shape Our World\" by Ron Weiss et al."],
    ["taxidermy", "curriculum.json", "https://www.amazon.com/Complete-Guide-Bird-Taxidermy-Janelli/dp/0811732002"],
    ["taxidermy", "research.md", "*The Complete Guide to Bird Taxidermy* by John Janelli"],
    ["taxidermy", "resources.md", "\"The Complete Guide to Bird Taxidermy\" by John Janelli"],
    ["tea", "resources.md", "**\"Tea Processing and Manufacture\"** (Y.H. Hui & E.Ö. Evranuz, eds.)"],
    ["tidal-pool-ecology", "research.md", "**Beachcomber's Guide to Seashore Life** (Thomas, 2013)"],
    ["tidal-pool-ecology", "research.md", "**Monterey Bay Aquarium** — \"Between Pacific Tides\""],
    ["tracking-and-trailing", "resources.md", "\"Desert Tracking\" by David Diaz"],
    ["tracking-and-trailing", "resources.md", "\"Wildlife of the Rocky Mountains: Tracking and Tracking Ecology\" by James Halfpenny"],
    ["typography", "curriculum.json", "\"The Art of Hand Lettering (Chapter 3)\","],
    ["typography", "research.md", "**The Art of Hand Lettering** by Shauna Lynn Panczyszyn"],
    ["typography", "resources.md", "**The Art of Hand Lettering** by Shauna Lynn Panczyszyn"],
    ["vexillology", "research.md", "*The Art of the Flag* by Whitney Smith"],
    ["vexillology", "resources.md", "**The Art of the Flag** by Whitney Smith"],
    ["vexillology", "resources.md", "*The Art of the Flag* (Smith)"],
    ["volcanology", "resources.md", "**Volcanic Processes** by Robin Gill (Oxford University Press)"],
  ])('%s/%s omits %s', (domain, file, wrong) => {
    expect(read(domain, file)).not.toContain(wrong);
  });
});
