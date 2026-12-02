# The Antikythera Mechanism — Resources

Links marked (verify) were not confirmed live when this file was written. Check them before relying on them. Where no specific video or simulator is verified, none is linked.

## Primary Sources (for lesson content)

- **Freeth et al. 2006, "Decoding the ancient Greek astronomical calculator known as the Antikythera Mechanism", Nature 444** — the AMRP CT study: gear trains, dials and inscriptions. Core source for L2, L3, L11–L15, L17–L19. https://doi.org/10.1038/nature05357
- **Freeth et al. 2008, "Calendars with Olympiad display and eclipse prediction on the Antikythera Mechanism", Nature 454** — Games dial, Saros and Exeligmos dials, Back Cover Inscription. Core source for L18–L20. https://doi.org/10.1038/nature07130
- **Freeth et al. 2021, "A model of the cosmos in the ancient Greek Antikythera Mechanism", Scientific Reports 11** — the planetary reconstruction and the 462 and 442 relations. Core source for L22–L25. https://doi.org/10.1038/s41598-021-84310-w
- **Wikipedia, "Antikythera mechanism"** — overview and entry point to the literature; supplementary for the gear and planetary lessons, where the papers above are the real source. https://en.wikipedia.org/wiki/Antikythera_mechanism
- **Wikipedia, "Antikythera wreck"** — the ship, its cargo and its dating (L1). https://en.wikipedia.org/wiki/Antikythera_wreck

## Books

- **Alexander Jones, *A Portable Cosmos: Revealing the Antikythera Mechanism, Scientific Wonder of the Ancient World* (Oxford University Press, 2017)** — the scholarly standard on the inscriptions and the astronomy. Used in L4, L18, L20, L22, L26.
- **Jo Marchant, *Decoding the Heavens: Solving the Mystery of the World's First Computer* (2008)** — a readable account of discovery and research, from Price through the AMRP. Used in L2, L3, L27.
- **Derek de Solla Price, *Gears from the Greeks: The Antikythera Mechanism, a Calendar Computer from ca. 80 B.C.* (Transactions of the American Philosophical Society, 1974)** — the first systematic study, useful as the "overturned reconstruction" example in L17.

## Data and Tools

- **NASA Eclipse Website, Saros series catalogue** — real eclipse series for the exercises in L8, L9, L10 and L19. Start at https://eclipse.gsfc.nasa.gov/ and navigate to the Saros catalogue pages; confirm the specific page before assigning an exercise (verify).
- **Hyperboloid-free tools:** any spreadsheet or Python for the continued-fraction and period-relation exercises (L5, L6, L9, L12, L23, L24). No special software is needed.

## Code and Simulators

- **fivasim/Antikythera-Simulation** — an Android app simulation. Not runnable in a browser. https://github.com/fivasim/Antikythera-Simulation
- **kirolab/3D-printed-Antikythera-mechanism** — a fully 3D-printed interpretation. Used in L29. https://github.com/kirolab/3D-printed-Antikythera-mechanism
- No browser-based simulator is linked, because none has been verified. State this to the student if they ask. Whenever a simulator is used, say which reconstruction it encodes.

## Museum and Project Pages

- **National Archaeological Museum, Athens** — home of the fragments and the Antikythera Youth. Use a deep collection page, not the homepage. Start from https://www.namuseum.gr and locate the Antikythera Mechanism collection page (verify).
- **Antikythera Mechanism Research Project (AMRP)** — the old site at http://www.antikythera-mechanism.gr is HTTP-only and may be dead (verify). If it doesn't load, use the museum's collection page instead.

## Video

- **Clickspring, "Machining the Antikythera Mechanism" series (YouTube)** — a maker's rebuild of the device, showing how each gear, dial and pin-and-slot is made. Relevant to L11, L12, L13, L15 and L29. Find specific episodes by searching the series title on the Clickspring channel, and link a particular episode only after confirming it. Channel site: https://www.clickspring.com (verify).

## People to Look Up

- **Derek de Solla Price** — pioneer of the radiographic study (1970s).
- **Michael Wright** — instrument curator and builder of working models.
- **Tony Freeth** — AMRP member; lead author of the 2006, 2008 and 2021 papers.
- **Alexander Jones** — historian of ancient astronomy; author of *A Portable Cosmos*.
- **Mike Edmunds** — AMRP member; astronomer and co-author on the Nature papers.
- **Christián C. Carman and James Evans** — authors of the eclipse-epoch dating argument (about 205 BC) discussed in L26 (2014).
- **Budiselić et al. (2020) and Woan & Bayley (2024)** — the Egyptian calendar ring hole-count debate in L11 (contested; cite both readings neutrally). Confirm the exact titles and links before quoting them.

## Unexpected Connections (for rabbit holes)

- **Su Song's astronomical clock tower (Kaifeng, 1088)** — water-driven, with an escapement (L28).
- **Al-Bīrūnī's geared lunisolar calendar (11th century)** — a later descendant in the geared-calendar tradition (L28).
- **Byzantine geared sundial-calendar (Science Museum, London)** — a surviving gear-trains-in-calendars example (L28).
- **Cicero, *De re publica* and *De natura deorum*** — the literary evidence for Archimedes' and Posidonius's spheres (L27).
- **Continued fractions in modern gear and calendar design** — the same method behind leap-year rules and the Metonic cycle (L5, L6).
## Lesson by lesson

Every link was checked.

### Lesson 1: What else was on the ship that carried the mechanism?
- 📄 [The Antikythera Shipwreck \(Smarthistory\)](https://smarthistory.org/the-antikythera-shipwreck) — It treats the wreck as a floating art market, so the mechanism shows up as one item in a cargo of luxury bronzes and marbles bound for Rome, and the page links to film of the 2019 return expedition\.
- 📄 [The Statues from the Antikythera Shipwreck, 125 Years Later \(Cambridge Core blog\)](https://www.cambridge.org/core/blog/?p=64717) — Most people know only the gears, but this post is about the dozens of statues the sponge divers hauled up first, which were the treasure everyone wanted in 1900\.
- 📄 [Antikythera Shipwreck \(Woods Hole Oceanographic Institution\)](https://www.whoi.edu/know-your-ocean/ocean-topics/ocean-human-lives/underwater-archaeology/antikythera-shipwreck) — It sets the 1900 divers, working at about 180 feet in brass helmets fed by hand-pumped air, beside the modern rebreather and robot survey of the same seabed\.
- 📄 [Return to the Antikythera Shipwreck: Treasures Found \(and Maybe a Second Ship\)](https://www.scientificamerican.com/blog/expeditions/return-to-the-antikythera-shipwreck-treasures-found-and-maybe-a-second-ship/) — A dispatch from the expedition itself in which the 'one ship' story gets complicated by hints of a second wreck nearby\.

### Lesson 2: How did 120 years of looking turn a lump of bronze into a computer?
- ▶ [Decoding the Heavens: The Antikythera Mechanism by Jo Marchant](https://www.youtube.com/watch?v=Iv-zWbxm2lY) — The journalist who wrote the book on the decipherment tells the century-long story as a relay of obsessive people, from Price's X-rays to Wright's models to the 2005 CT team\.
- 📑 [Alexander Jones on Derek de Solla Price and the Antikythera Mechanism \(Proceedings of the American Philosophical Society\)](https://www.amphilsoc.org/sites/default/files/2019-03/attachments/Jones.pdf) — A leading expert shows what Price got brilliantly right in Gears from the Greeks and what he got wrong, which shows how a field moves forward\.
- 📄 [Decoding an Ancient Computer \(Tony Freeth, Scientific American\)](https://www.cs.virginia.edu/~robins/Decoding_an_Ancient_Computer.pdf) — Freeth tells the story firsthand, including how Michael Wright found that the back dials were spirals and not rings\.
- 📄 [Michael T\. Wright \(curator\)](https://Www.Wikipedia.org/wiki/Michael_T._Wright_%28curator%29) — It profiles the museum curator who spent decades on the mechanism with little recognition, then built working models that overturned Price's\.

### Lesson 3: How do you read a lump of corroded bronze?
- ▶ [The Antikythera Cosmos \(Tony Freeth / UCL\)](https://www.youtube.com/watch?v=1ebB0tyrMa8) — You watch CT slices turn tiny letters hidden inside the corrosion into gear ratios, which then become a working model of the cosmos\.
- 📑 [Decoding the ancient Greek astronomical calculator known as the Antikythera Mechanism \(Freeth et al\., Nature 2006\)](https://www.cse.buffalo.edu/faculty/rapaport/Papers/Papers.by.Others/ComprHist/freethetal06-antikythera.pdf) — This is the paper where CT and PTM roughly doubled the readable text; the figures alone, with gears and letters seen through solid bronze, are worth the visit\.
- 📄 [Experts recreate a mechanical Cosmos for the world's first computer \(UCL News\)](https://www.ucl.ac.uk/news/2021/mar/experts-recreate-mechanical-cosmos-worlds-first-computer) — It explains in plain language how 82 fragments, only about a third of the original, could still give up the design of the lost front\.

### Lesson 4: What do we actually know, and how sure are we?
- ▶ [The Antikythera Mechanism Explained with Dr\. Tony Freeth \(World History Encyclopedia\)](https://www.worldhistory.org/video/3015/the-antikythera-mechanism-explained-with-dr-tony-f/) — Listen for the moments when Freeth switches from 'we can see' to 'we think', which is the difference between attested and reconstructed in practice\.
- 📑 [A Model of the Cosmos in the ancient Greek Antikythera Mechanism \(Freeth et al\., Scientific Reports 2021\)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7955085) — An open-access paper that claims to be the first model fitting all the evidence, so you can test whether each piece of the reconstruction is attested, inferred or a guess\.
- 📑 [Epoch dates of the Antikythera Mechanism \(Alexander Jones, ISAW Papers 17\)](https://dlib.nyu.edu/awdl/isaw/isaw-papers/17) — It shows how a careful scholar weighs disputed evidence on dating, and the appendix answers claims that the device isn't ancient\.
- 📄 [Smithsonian Magazine on reconstructing the lost](https://www.smithsonianmag.com/history/ai-recreating-lost-art-and-architecture-180977257/) — A useful corrective: it notes that the researchers don't yet know whether the 2021 model could have been built with Greek technology of the time\.

### Lesson 5: Why don't months fit neatly into years?
- ▶ [Sidereal and Synodic Months Explained](https://www.youtube.com/watch?v=5l3_7FENelU) — A short animation of why the Moon takes about two extra days to get back to full moon after it has already gone once around the stars\.
- 🕹 [Sidereal and Synodic Periods \(NAAP simulator, University of Nebraska\)](https://cse.unl.edu/~astro/naap/motion3/sidereal_synodic.html) — You drive the Earth and Moon yourself and can watch the 27\.3-day and 29\.5-day months separate\.
- ▶ [Infinite fractions and the most irrational number \(Mathologer\)](https://www.youtube.com/watch?v=CaasbfdJdJg) — A lively look at continued fractions that makes it clear why 12/1, 25/2, 37/3, 99/8 and 235/19 are the best approximations to 12\.368 that small numbers allow\.
- 📑 [Pope Gregory, the Calendar, and Continued Fractions \(Eisenbrand, Documenta Mathematica 2012\)](https://www.maths.tcd.ie/EMIS/journals/DMJDMV/vol-ismp/23_eisenbrand-friedrich.html) — A short, readable paper showing that calendar makers have used the same convergent trick for leap years, so the Greek month-fitting problem has a modern cousin\.

### Lesson 6: Why 19 years, 235 months and 254 laps?
- ▶ [The Antikythera Mechanism Episode 6 - Making The Metonic Calendar Train \(Clickspring\)](https://www.youtube.com/watch?v=RF18TlkDqIc) — A machinist cuts the gears that drive the calendar pointer through the five-turn spiral of 235 month cells in 19 years.
- 📄 [Metonic cycle \(Wikipedia\)](https://en.wikipedia.org/wiki/Metonic_cycle) — It shows that 235 months miss 19 years by only about two hours, and that the same cycle still sets the date of Easter and the Hebrew leap months\.
- 📄 [Callippic cycle \(Wikipedia\)](https://en.wikipedia.org/wiki/Callippic_cycle) — Callippus took four Metonic cycles and dropped one day to fix the drift, a small correction that kept the calendar right for centuries\.
- 📄 [The Antikythera mechanism \(And now it's all this blog\)](https://leancrew.com/all-this/2024/12/the-antikythera-mechanism/) — An engineer works through the gear-train arithmetic himself, which is the clearest way to see why the Moon pointer makes 254 laps, 235 \+ 19, in one Metonic cycle\.

### Lesson 7: Why does the Moon speed up and slow down?
- ▶ [Moon Phase and Libration, 2012](https://www.youtube.com/watch?v=rfLrVSCGjmU) — A year of the real Moon compressed into minutes: you can see it swell, shrink and rock side to side, which shows that its speed and distance really do change\.
- ▶ [The Antikythera Mechanism Episode 9 - Making The Epicyclic Pin and Slot Gearing \(Clickspring\)](https://www.youtube.com/watch?v=v19cu2hj2Ms) — A machinist builds the device's cleverest part by hand: two gears on axes about a millimetre apart, joined by a pin in a slot, which make the Moon pointer speed up and slow down\.
- 📄 [Lunar theory \(Wikipedia\)](https://en.wikipedia.org/wiki/Lunar_theory) — Follows the 2,000-year effort to model the Moon's uneven motion, from Hipparchus's epicycle that goes round once per anomalistic month to Ptolemy's patches and Newton's struggles\.
- 📄 [Lunar precession \(Wikipedia\)](https://en.wikipedia.org/wiki/Lunar_precession) — Explains why the perigee goes all the way round the sky in about 8\.85 years, and why that turns the 27\.55-day anomalistic month into a period of its own\.

### Lesson 8: When can an eclipse happen at all?
- ▶ [Why Isn't There An Eclipse Every Month?](https://www.youtube.com/watch?v=Z4C9bCg2AHU) — Answers the obvious puzzle: if the Moon passes between us and the Sun every month, why do we hardly ever see an eclipse?
- 🕹 [2017 Eclipse and the Moon's Orbit \(NASA SVS\)](https://svs.gsfc.nasa.gov/4324) — NASA's visualisation of the Moon's 5° tilt, where you watch the nodes line up with the Sun and see why eclipses come in seasons\.
- 📄 [Astronomical Diaries \(Livius\)](https://www.livius.org/articles/concept/astronomical-diaries/) — Shows the clay-tablet records Babylonian scribes kept night after night for centuries, where eclipses sit next to grain prices and political news; Greek astronomers later relied on these records\.

### Lesson 9: How can three different months almost agree? The Saros and the Exeligmos
- ▶ [The fascinating math behind solar eclipses and the Saros cycle](https://www.youtube.com/watch?v=hNvpVB4Ians) — Shows how three months that don't match almost line up after 18 years, so an eclipse comes back almost unchanged\.
- 📄 [Eclipses and the Saros \(NASA\)](https://eclipse.gsfc.nasa.gov/SEsaros/SEsaros.html) — Fred Espenak's NASA page, which sets out 223 synodic ≈ 242 draconic ≈ 239 anomalistic months and explains why the leftover third of a day moves each eclipse 120° west\.
- ▶ [The Antikythera Mechanism Episode 7 - Making The Saros & Exeligmos Train \(Clickspring\)](https://www.youtube.com/watch?v=vDYnxxUV4Nk) — The Saros and Exeligmos cut into bronze: you watch the gears made that move the eclipse dial's pointers on the real device\.
- 📑 [Eclipse Prediction on the Ancient Greek Astronomical Calculating Machine Known as the Antikythera Mechanism \(Freeth, PLOS ONE\)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4116162/) — An open-access paper showing how researchers rebuilt the device's whole 223-month eclipse spiral from the few glyphs that survive, which makes it something like a detective story\.

### Lesson 10: Can you rebuild the cycles from scratch?
- ▶ [Infinite fractions and the most irrational number \(Mathologer\)](https://www.youtube.com/watch?v=CaasbfdJdJg) — Shows how continued fractions find the best fractions for any ratio, which is the same tool that produces 19 years ≈ 235 months\.
- 📄 [Lunar period approximations \(John D\. Cook\)](https://www.johndcook.com/blog/2026/04/12/lunations/) — A short worked example that runs month lengths through continued fractions and gets familiar ancient cycles back, so you can check your own calculation against it\.
- 📄 [Calendars and continued fractions \(John D\. Cook\)](https://www.johndcook.com/blog/2018/05/30/calendars-and-continued-fractions/) — Shows that leap-year rules are continued-fraction convergents, so you meet the method on a calendar you already use\.
- 📄 [Eclipse cycle \(Wikipedia\)](https://en.wikipedia.org/wiki/Eclipse_cycle) — A large table of every known eclipse cycle with its month counts, useful for checking which near-matches you found yourself and which the ancients used\.

### Lesson 11: What does turning the crank actually do?
- ▶ [The Antikythera Mechanism Episode 2 - The Main Solar Drive Wheel B1 \(Clickspring\)](https://www.youtube.com/watch?v=eb9J5a5eaWs) — The whole device starts from this one four-spoked wheel that turns once a year, and here you watch it made from scratch\.
- ▶ [How the Antikythera Mechanism Works: Every Gear, Animated](https://www.youtube.com/watch?v=I5ET4o9qY0U) — Turn the crank and follow the motion out from b1 to every pointer, including where each meshing reverses the direction\.
- 📄 [Gravitational wave researchers cast new light on Antikythera mechanism mystery \(University of Glasgow\)](https://www.gla.ac.uk/news/headline_1086643_en.html) — Physicists used gravitational-wave statistics on the calendar ring's holes and concluded there were 354 or 355 holes, not the 365 of an Egyptian calendar\.
- 📑 [An improved calendar ring hole-count for the Antikythera mechanism \(Woan & Bayley, arXiv\)](https://arxiv.org/abs/2403.00040) — An open preprint you can read alongside the press release to see how the hole count is estimated from the spacing of the holes that survive, and why 365 comes out implausible\.

### Lesson 12: How do you build a ratio no single pair of gears can make?
- ▶ [Compound Gear Trains](https://www.youtube.com/watch?v=fPHVUuezNck) — Shows the key move: put two gears on one shaft and their ratios multiply, so you can reach ratios no single pair of gears can give\.
- 📄 [Gear ratios and compound gear ratios \(woodgears\.ca\)](https://woodgears.ca/gear/ratio.html) — A woodworker who builds real gear clocks explains how he splits a target ratio into stages he can actually cut, which is the same problem the ancient maker faced\.
- ▶ [The Antikythera Mechanism Episode 6 - Making The Metonic Calendar Train \(Clickspring\)](https://www.youtube.com/watch?v=RF18TlkDqIc) — The Metonic pointer makes 5/19 turns per year along a five-turn spiral that marks 235/19 synodic months per year. The 127-tooth gear belongs to the mean lunar sidereal train, whose output is 254/19 turns per year (lesson 13).
- 📑 [A Model of the Cosmos in the ancient Greek Antikythera Mechanism \(Freeth et al\., Scientific Reports 2021\)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7955085) — An open-access paper in which the team picks planetary periods whose prime factors could be built as gears, and tests them against real tooth counts like the surviving 63-tooth gear\.

### Lesson 13: Why does the Moon need a 127-tooth gear?
- ▶ [The Antikythera Mechanism Episode 8 - Making The Mean Lunar Sidereal Train \(Clickspring\)](https://www.youtube.com/watch?v=OBI54xujkN0) — You watch a master clockmaker cut the Moon train's gears, 127-tooth wheel included, by hand, so 254/19 turns into metal you can see turning\. It's a long build episode, not a quick explainer\.
- 📄 [The Antikythera Mechanism I \(AMS Feature Column, Bill Casselman\)](https://www.ams.org/publicoutreach/feature-column/kyth2.html) — A mathematician multiplies out the gear train himself and shows how 64/38 × 48/24 × 127/32 lands exactly on 254/19\. This page blocked our automated check, so it may need opening in a browser\.
- 📄 [Dissecting an ancient computer \(Astronomy\)](https://www.astronomy.com/science/dissecting-an-ancient-computer/) — It tells how Price saw that 127 × 2 = 254 and suddenly knew which gear was counting the Moon's trips around the stars\.
- ▶ [The Antikythera Mechanism Explained with Dr\. Tony Freeth](https://youtube.com/watch?pp=0gcJCdgAo7VqN5tD&v=0y-Qxw4DLOY) — The researcher who led the modern reconstruction explains the lunar gearing himself, from someone who worked it out\. Its length couldn't be checked\.

### Lesson 14: How do you count the teeth on a gear that's half missing?
- ▶ [The Antikythera Mechanism Ep\. 10 - New Research - Is this a 354-day Lunar Calendar? \(Clickspring\)](https://www.youtube.com/watch?v=MkKgdq57uOo) — Clickspring rebuilds a full ring from a broken surviving arc and asks how many holes it had, the same detective problem as counting a half-missing gear\.
- 📑 [Woan & Bayley \(2024\): an improved calendar-ring hole count for the Antikythera mechanism](https://arxiv.org/abs/2403.00040) — Two physicists take a few fractured arcs and arrive at '355\.24 \+1\.39/−1\.36' holes, a worked example of a count with real error bars\.
- 📑 [Freeth et al\. \(2006\), Decoding the ancient Greek astronomical calculator \(Nature\)](https://www.cse.buffalo.edu/faculty/rapaport/Papers/Papers.by.Others/ComprHist/freethetal06-antikythera.pdf) — This is the primary paper that used CT scans to argue the big Saros gear had 223 teeth, and its figures show how much of the wheel actually survives\.
- 📄 [Decoding an Ancient Computer \(Tony Freeth, Scientific American\)](https://www.cs.virginia.edu/~robins/Decoding_an_Ancient_Computer.pdf) — Freeth explains for a general reader why a gear with 223 teeth, the number of months in the eclipse cycle, was the key that unlocked the back dials\.

### Lesson 15: How can gears make the Moon wobble?
- ▶ [The Antikythera Mechanism Episode 9 - Making The Epicyclic Pin and Slot Gearing \(Clickspring\)](https://www.youtube.com/watch?v=v19cu2hj2Ms) — You see the tiny pin in its slot, the two offset axes and the gear riding on another gear built at real scale, and then turning the uneven Moon\. It's a long build episode, not a quick explainer\.
- 📄 [The Antikythera Mechanism \(ASME Mechanical Engineering feature\)](https://www.asme.org/wwwasmeorg/media/ResourceFiles/EngineeringTopics/TechnologySociety/0918_MEM_FEA_antikythera-mechanism.pdf) — An engineer's view shows that a 1\.1 mm offset between two axes is all it takes to make the Moon speed up and slow down\.
- 📑 [Carman, From Babylonian records to pin and slot \(Notre Dame workshop\)](https://www3.nd.edu/~histast/workshops/2017ndxiii/Carman%20-%20From%20Babylonian%20records%20to%20pin%20and%20slot.pdf) — It traces a line from Babylonian clay-tablet records of the Moon's speed to the Greek gearing that copies it\.

### Lesson 16: Can you turn a new period relation into gears and explain the wobble?
- 📑 [Freeth et al\. \(2021\), A Model of the Cosmos in the ancient Greek Antikythera Mechanism \(Scientific Reports, open access\)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7955085/) — You can watch the method you're learning used for real: the team takes period relations for the planets, factors them into tooth counts that fit the space, and builds working gear trains\.
- 📑 [Freeth & Jones \(2012\), The Cosmos in the Antikythera Mechanism \(ISAW Papers 4\)](https://dlib.nyu.edu/awdl/isaw/isaw-papers/4/) — It's an open, readable case study of choosing gear ratios from ancient astronomical cycles when only a few teeth and inscriptions survive\.
- ▶ [Antikythera Mechanism Part 1 \(Nature Video\)](https://m.youtube.com/watch?v=DiQSHiAYt98) — A short animated reconstruction to replay before you explain the pin-and-slot wobble in your own words\.

### Lesson 17: How could one small ball show the Moon's phase?
- 📑 [Carman & Di Cocco \(2016\), The moon phase anomaly in the Antikythera Mechanism \(ISAW Papers 11\)](https://isawnyu.github.io/isaw-papers-awdl/11/isaw-papers-11-offprint.xhtml) — It describes the surviving moon-phase parts in fragment C in detail and argues that a gear in Wright's reconstruction faces the wrong way, which is a real reconstruction dispute\.
- ▶ [The Antikythera Mechanism Episode 12, Part 3 - Completing The Lunar Phase Assembly \(Clickspring\)](https://www.youtube.com/watch?v=0WNUwtD3zmY) — You see the half-silver, half-black ball assembled and turning, showing the Moon's phase from the gap between the Sun and Moon pointers\. Clickspring calls it a 'marathon episode', so expect it to run long\.
- 📄 [Differential gearing in the Antikythera mechanism \(AMS Feature Column\)](https://www.ams.org/publicoutreach/feature-column/diff4.html) — It explains Price's elegant differential-gear idea step by step, so you can see what the later reconstructions rejected\. This page blocked our automated check, so it may need opening in a browser\.
- 📑 [Freeth et al\. \(2006\), Decoding the ancient Greek astronomical calculator \(Nature\)](https://www.cse.buffalo.edu/faculty/rapaport/Papers/Papers.by.Others/ComprHist/freethetal06-antikythera.pdf) — This is the paper that replaced Price's differential with a different gear layout; compare its figures with the AMS page\.

### Lesson 18: What are the spirals on the back counting?
- ▶ [Antikythera Mechanism Part 2 \(Nature Video\)](https://www.youtube.com/watch?v=znM0-arQvHc) — A short Nature film on the 2008 surprise: the back face tracked eclipses and the dates of the Panhellenic Games\.
- 📄 [Nature news \(2008\): the Antikythera mechanism and the Olympiad dial](https://www.nature.com/news/2008/080730/full/454561a.html) — It reports how the month names on the Metonic spiral turned out to be Corinthian, which points to where the machine may have come from\.
- 📄 [Antikythera mechanism: eclipses and the Olympics \(Scientific American\)](https://www.scientificamerican.com/article/antikythera-mechanism-eclipse-olympics/) — It shows the Games dial as a sports calendar that counted the Olympics, Nemean, Isthmian, Pythian and the local Naa\.
- 📑 [Iversen, the Games dial and the Halieia of Rhodes](https://archive.nyu.edu/jspui/bitstream/2451/61288/47/02.%20Iversen.pdf) — It works out a word that was still unread in 2008 and argues it names the Halieia games of Rhodes\.

### Lesson 19: How would a Greek owner read an eclipse forecast?
- ▶ [Eclipse Predictions with the Antikythera Mechanism](https://www.youtube.com/watch?v=XWS3_ajtq9w) — Watching the pointer move along the spiral and land on a glyph shows you how an owner read an eclipse forecast before you try one yourself\.
- ▶ [The Antikythera Mechanism Episode 7 - Making The Saros & Exeligmos Train \(Clickspring\)](https://www.youtube.com/watch?v=vDYnxxUV4Nk) — A machinist cuts by hand the gears that turn the Saros and Exeligmos pointers, and seeing them made explains why the eclipse spiral has 223 cells\.
- 📑 [Eclipse Prediction on the Ancient Greek Astronomical Calculating Machine Known as the Antikythera Mechanism \(Freeth, PLOS ONE 2014\)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4116162/) — This open-access paper works through a real reading: the pointer reaches month 78, where the glyph forecasts a solar eclipse in the first hour after dawn\.
- 📄 [Scientific American: Antikythera mechanism, eclipses and the Olympics](https://www.scientificamerican.com/article/antikythera-mechanism-eclipse-olympics/) — It explains how one device could show an eclipse forecast and also count the years to the next Games, so you can see what an owner used it for\.

### Lesson 20: What does the user's manual tell a new owner?
- 📄 [Ancient Greek 'Computer' Came with a User Guide \(Live Science\)](https://www.livescience.com/55168-antikythera-mechanism-had-user-manual.html) — It reports the 2016 news that the device came with a text describing its own dials, so you can see why that finding caught people's attention\.
- 📑 [The Back Cover Inscription \(Bitsakis & Jones, Almagest 2016\)](https://archive.nyu.edu/bitstream/2451/71597/8/IAM%205%20bitsakis-jones-2016-the-back-cover-inscription.pdf) — This is the primary edition, free to read: you can go through the surviving Greek line by line, and the authors explain why 'instruction manual' is not quite the right name for it\.
- ▶ [The Antikythera Mechanism Explained with Dr\. Tony Freeth](https://www.youtube.com/watch?v=0y-Qxw4DLOY) — Freeth, the lead researcher, goes through the dials one at a time, which is the tour a new owner would need\.

### Lesson 21: Can you read every dial from its pointers alone?
- 🕹 [Antikythera Mechanism \(Wolfram Demonstrations Project\)](https://demonstrations.wolfram.com/AntikytheraMechanism/) — You turn the crank and read the date and Moon phase from the pointers, and the demo leaves out the planetary gears because they are only reconstructed, which is good practice for labelling what is attested and what is not\.
- 📑 [Eclipse Prediction on the Antikythera Mechanism \(Freeth 2014\), worked operator example](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4116162/) — Its step-by-step example of an operator turning to a month and reading the glyph and index letter makes a ready-made drill you can check your own reading against\.
- 🕹 [Antikythera Mechanism emulator \(Diomidis Spinellis\)](https://www.spinellis.gr/sw/ameso/index.en.html) — It is a full emulator built from the research project's findings, with a button for each dial, so you can practise reading every dial and then check your answers\.

### Lesson 22: What does the Front Cover Inscription say about the planets?
- 📑 [The Front Cover Inscription \(Anastasiou et al\., Almagest 2016\)](https://archive.nyu.edu/bitstream/2451/71597/7/IAM%204%20anastasiou-et-al-2016-the-front-cover-inscription.pdf) — It is the attested text itself, set out planet by planet with the intervals between synodic events, which is as close as you can get to reading the original\.
- 📄 [Experts recreate a mechanical Cosmos for the world's first computer \(UCL News\)](https://www.ucl.ac.uk/news/2021/mar/experts-recreate-mechanical-cosmos-worlds-first-computer) — It tells how two numbers in the X-rays, 462 and 442, became the main clues to the lost planetary display\.
- ▶ [The Antikythera Cosmos](https://www.youtube.com/watch?v=1ebB0tyrMa8) — It shows the reconstructed planetary display moving, so you can see what the inscription is thought to describe\.
- 📑 [A Model of the Cosmos in the ancient Greek Antikythera Mechanism \(Freeth et al\., Sci Rep 2021\)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7955085) — Figure 1 highlights the Greek numerals for 462 and 442 on the scans, so you can see the evidence itself rather than someone's summary of it\.

### Lesson 23: How do you turn a planet's cycle into a period relation?
- 🕹 [The pentagram of Venus \(interactive\)](https://robaina.github.io/VenusPentagram) — You watch Venus draw five loops in eight years, so the 5-in-8 relation is something you have seen before you calculate it\.
- 📄 [The five petals of Venus \(EarthSky\)](https://earthsky.org/astronomy-essentials/five-petals-of-venus/) — It explains that the pattern drifts about 1\.5° every eight years, which is exactly why a longer relation like 289 in 462 is more accurate\.
- ▶ [Continued Fractions, Euclidean Algorithm and Fibonacci Numbers](https://www.youtube.com/watch?v=JAqr1hF9Rqs) — It teaches the method you will use to turn a planet's ratio of cycles to years into a short list of ever-better period relations\.
- 📑 [A Model of the Cosmos \(Freeth et al\. 2021\), section on period relations](https://pmc.ncbi.nlm.nih.gov/articles/PMC7955085) — It shows how the team recovered the Venus and Saturn cycles using an ancient Greek method attributed to Parmenides, which you can compare with your continued-fraction results\.

### Lesson 24: Why 462 and 442? Can you factor a planet into gears?
- 📄 [On the Teeth of Wheels \(American Scientist\)](https://www.americanscientist.org/article/on-the-teeth-of-wheels) — It shows how clockmakers factor a target ratio into gear teeth, the same reasoning that makes 462 = 2·3·7·11 useful\.
- 📑 [A Model of the Cosmos \(Freeth et al\. 2021\), planetary gear trains](https://pmc.ncbi.nlm.nih.gov/articles/PMC7955085) — It shows how the factors of 462 and 442 let gear trains share parts, including the surviving 63-tooth gear that matches the Venus train\.
- ▶ [Geocentric Planetarium in the Antikythera Mechanism \(Freeth/Jones 2012 model\)](https://www.youtube.com/shorts/kyfaSZx31ac) — In under a minute you see how many planetary gears have to fit in a very small space, which is the problem the shared factors help solve\.
- 📑 [The Draconic gearing of the Antikythera Mechanism: Assembling Fragment D \(Voulgaris et al\.\)](https://arxiv.org/pdf/2104.06181) — Researchers who built the 2021 planetary design in bronze say it has serious mechanical problems, a useful reminder that these gear trains are reconstructions rather than settled fact\.

### Lesson 25: How good is the 2021 planetary model?
- ▶ [The Antikythera Cosmos](https://www.youtube.com/watch?v=1ebB0tyrMa8) — The UCL team's own film walks through how they went from a handful of surviving gears and inscriptions to a whole planetary front, so you can see exactly where the evidence stops and the reconstruction begins\.
- 📑 [A Model of the Cosmos in the ancient Greek Antikythera Mechanism \(Freeth et al\. 2021\)](https://pmc.ncbi.nlm.nih.gov/articles/PMC7955085) — This is the open-access 2021 paper itself, with very clear figures, and it boldly claims to be the first model that fits all the physical evidence and inscriptions, which is a claim you can test as you read\.
- 📑 [The Draconic gearing of the Antikythera Mechanism: Assembling the Fragment D \(Voulgaris et al\.\)](https://arxiv.org/pdf/2104.06181) — A rival team built parts in bronze and argues that the 2021 planetary gearing has real mechanical problems, which shows how a reconstruction can be challenged in practice\.
- 📄 [Michael T\. Wright \(curator\)](https://en.wikipedia.org/wiki/Michael_T._Wright_%28curator%29) — Wright's pointer-based planetarium was the scheme the 2021 beads-on-rings model set out to replace, and he still defended it, so you get the other side of the argument\.

### Lesson 26: Who built it, where and when?
- ▶ [Antikythera Mechanism Part 2 \(Nature Video\)](https://www.youtube.com/watch?v=znM0-arQvHc) — A short Nature piece on the 2008 discovery that the back dials carry a regional month calendar and a games cycle, which were the clues that first pointed to a Corinthian connection\.
- 📄 [Antikythera mechanism: eclipses and the Olympics \(Scientific American\)](https://www.scientificamerican.com/article/antikythera-mechanism-eclipse-olympics/) — Words like NEMEA and OLYMPIA engraved on a calculating machine make a vivid entry point to the question of who it was built for\.
- 📑 [Paul Iversen on the Games Dial and calendar](https://archive.nyu.edu/jspui/bitstream/2451/61288/47/02.%20Iversen.pdf) — Six letters read as the Halieia of Rhodes are enough for Iversen to argue for a Rhodian workshop and an Epirote client, a good example of a small piece of evidence carrying a big claim\.
- 📄 [New Dates Calculated for Greece's Antikythera Mechanism \(Archaeology\)](https://archaeology.org/news/2014/12/01/141201-antikythera-mechanism-eclipses) — A short account of how eclipse records were used as a sieve to push the dial's start date back to 205 BC, set against the 150–100 BC dating from lettering style\.

### Lesson 27: Was it one of a kind?
- ▶ [Building the sphere of Archimedes \(Nature Video\)](https://www.youtube.com/watch?v=L6ycFs1waLo) — Michael Wright actually builds the sort of device Cicero describes, and seeing it run raises the real question: is this what the text says, or only what it might suggest?
- 📄 [Spheres and Planetaria: ancient sources \(NYU Archimedes project\)](https://math.nyu.edu/Archimedes/Sphere/SphereSources.html) — The ancient passages on Archimedes' sphere, Cicero's among them, are collected on one page in translation, so you can check for yourself what they attest and what they leave unsaid\.
- 📄 [Archimedes' Planetarium \(Museo Galileo\)](https://exhibits.museogalileo.it/archimedes/object/ArchimedesPlanetarium.html) — A museum page that sets out what is known about Archimedes' planetarium, which can be compared directly with the surviving Antikythera fragments\.
- 📑 [Astronomical Instrumentation and Sociopolitical Philosophy in Cicero's De Re Publica and De Natura Deorum](https://camws.org/sites/default/files/meeting2020/abstracts/2029CiceroPhilosophy.pdf) — This short abstract asks whether Cicero's spheres \(Archimedes' and Posidonius's\) were real instruments at all or philosophical props\.

### Lesson 28: What came after the Antikythera mechanism?
- ▶ [Su Song's Cosmic Engine](https://www.youtube.com/watch?v=btnjn598EEQ) — Su Song's water-driven clock tower, with its rotating armillary sphere and automata, shows a whole other civilisation mechanising the sky about a thousand years after the Antikythera mechanism\.
- 📄 [Byzantine sundial-calendar \(Science Museum\)](https://collection.sciencemuseumgroup.org.uk/objects/co1082/byzantine-sundial-calendar) — The museum calls it the second-oldest geared device known, after the Antikythera mechanism, and it is a pocket-sized sundial that also shows the Moon's phase\.
- 📄 [Model of al-Biruni's geared calendar \(Science Museum\)](https://collection.sciencemuseumgroup.org.uk/objects/co1102/model-of-al-birunis-geared-calendar) — Al-Bīrūnī's eight-gear lunisolar calendar survives only as a written description, and this model shows how closely it resembles the Byzantine device, a clue to a tradition that never fully died out\.
- ▶ [How to read Prague Astronomical Clock – short and easy explanation](https://www.youtube.com/watch?v=wpVN4mx8O0A) — A Prague guide teaches you to read the medieval orloj's Sun, Moon and zodiac dials, and the same dial-reading skills carry straight back to the Antikythera mechanism\.

### Lesson 29: How do people rebuild it today?
- ▶ [Building The World's First Computer – Antikythera Mechanism Episode \#1 \(Clickspring\)](https://youtube.com/watch?pp=0gcJCa0JAYcqIYzv&v=ML4tw_UzqZE) — A master machinist sets out to rebuild the mechanism using only tools and methods the ancient makers could have had, and the project ended up adding something new to the research itself\.
- ▶ [Print an Antikythera Mechanism Replica \(Part 1\)](https://www.youtube.com/watch?v=66Oq4nNQ1sc) — It shows that you can print and assemble a working version at home, and following the build makes clear how much of any model is the designer's chosen reconstruction\.
- 🕹 [Antikythera web VR model \(Thomas Weibel\)](https://www.thomasweibel.ch/antikythera) — You can rotate the main fragment in your browser and fade between layers to see which gears are really in the bronze and which are inferred\.
- 🕹 [Antikythera Mechanism \(Wolfram Demonstrations\)](https://demonstrations.wolfram.com/AntikytheraMechanism/) — This simulator deliberately models only the Sun and Moon gearing, which is the attested part, a neat example of a simulator committing to one specific reconstruction\.

### Lesson 30: Can you trace one eclipse from crank to glyph?
- ▶ [The Antikythera Mechanism Episode 7 – Making The Saros & Exeligmos Train \(Clickspring\)](https://www.youtube.com/watch?v=vDYnxxUV4Nk) — You watch the exact gear train between the crank and the eclipse spiral being cut and meshed, so the chain stops being a diagram and becomes metal\.
- 📑 [Eclipse Prediction on the Ancient Greek Astronomical Calculating Machine Known as the Antikythera Mechanism \(Freeth 2014\)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4116162/) — The paper includes a worked example where the pointer lands on month 78 and the glyph reads 'solar eclipse, first hour after dawn', which is the crank-to-glyph exercise done for you in the open literature\.
- 🕹 [YAAS 2\.1 – Yet Another Antikythera Simulator](https://satadorus.eu/x_ite/yaas_2_1/yaas_2_1.html) — A 3D gear-train simulator you can turn yourself to follow how the motion travels from the main drive through the trains to the dials\.
