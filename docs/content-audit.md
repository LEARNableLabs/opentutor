# Content audit: citations and books (#301, step 1)

Run on 2026-11-30 over 21 of the 293 shipped domains. The run changed no domain content. The nine wrong
claims it confirmed were fixed afterwards: see [Step 2](#step-2-the-nine-wrong-claims). The rates, line
numbers and raw output here describe the files as they were before that fix.

## Result

After checking every flagged item by hand:

| File | Citations | No such work located | Real work, wrong title or author | Confirmed error rate |
|---|--:|--:|--:|--:|
| `research.md` | 85 | 3 (3.5%) | 2 (2.4%) | **5 (6%)** |
| `resources.md` books | 107 | 5 (4.7%) | 4 (3.7%) | **9 (8%)** |

| Domain group | Domains | `research.md` errors | `resources.md` book errors |
|---|--:|--:|--:|
| maths | 8 | 0 / 26 (0%) | 0 / 30 (0%) |
| sciences | 4 | 1 / 9 (11%) | 1 / 14 (7%) |
| humanities | 5 | 0 / 35 (0%) | 1 / 40 (3%) |
| crafts | 4 | 4 / 15 (27%) | 7 / 23 (30%) |

| Build | Domains | `research.md` errors | `resources.md` book errors |
|---|--:|--:|--:|
| bulk (the 2026-08-21 commit) | 16 | 5 / 55 (9%) | 9 / 89 (10%) |
| individual | 5 | 0 / 30 (0%) | 0 / 18 (0%) |

| Error kind (the issue's four) | Measured |
|---|---|
| Invented citation (`research.md`) | 3 / 85 |
| Invented book (`resources.md`) | 5 / 107 |
| Wrong metadata (both files) | 6 / 192 |
| Factual error in lessons or notes | **not measured** |

The errors sit in 4 of the 21 domains: `stained-glass`, `leathercraft`, `glaciology` and
`eastern-philosophy`. Several books appear in both files, so the 14 errors are 9 distinct claims.

## How to read these numbers

- **The sample is small.** A group holds 4 to 8 domains, and two domains supply all the crafts
  errors. Treat the group rates as a direction, not an estimate with a narrow margin.
- **Build and group are confounded.** Four of the five individually built domains are maths, and crafts
  has none. The zero for individual builds may be the subject rather than the build.
- **"No such work located" is not proof of invention.** It means the indexes and a web search turned up
  no work by that title and author.
- **The rates are probably a floor.** A citation passes if one cited author appears on a record with
  that title, and a year passes if any edition is within a year of it. Editions, publishers, page or
  chapter claims, and whether a work says what the domain claims were not checked.
- **Not covered:** computing and engineering domains were not sampled. Courses, videos, tools, websites
  and people are not citations here. Paper citations in `resources.md` are outside the issue's scope;
  see below.
- **`curriculum-qa` was not run.** It is a multi-agent workflow (`.claude/workflows/curriculum-qa.js`),
  not available to this headless run, and it writes a `qa-report.md` into the domain it checks. So no
  factual-error rate is reported.

### Seen but not counted: papers in `resources.md`

`distillation/resources.md` lines 87–97 list four journal papers with a title, journal, year and
publisher URL, and no authors. None of the four titles matched in Semantic Scholar, arXiv, OpenAlex or
Open Library. They are not in the rates above, and their URLs were not checked. The next step should
cover paper citations in `resources.md` too. An entry that labels itself a paper or an essay, such as
Grice at `linguistics/resources.md:225` or Mulvey at `film-theory/resources.md:13`, is left out of the
book rate for the same reason.

## Step 2: the nine wrong claims

Each claim was checked again on 2026-11-30 against Open Library, Crossref and OpenAlex, with web searches
for the ones the indexes lack. A work was corrected where the intended one could be verified, and removed
where the claimed title could not be found. No removed work was replaced by another. No `curriculum.json`
lesson referred to any of these books.

| Claim | Outcome | Now | Evidence |
|---|---|---|---|
| glaciology: *The Physics of Glaciers*, Hooke, 4th ed. (research, resources) | Corrected title and edition | *Principles of Glacier Mechanics*, Hooke, 3rd ed. | [DOI 10.1017/9781108698207](https://doi.org/10.1017/9781108698207) |
| eastern-philosophy: *Buddhist Modernism*, Sharf (resources) | Corrected title; marked as an article | "Buddhist Modernism and the Rhetoric of Meditative Experience", *Numen*, 1995 | [DOI 10.1163/1568527952598549](https://doi.org/10.1163/1568527952598549) |
| stained-glass: *The Complete Book of Stained Glass*, Wardell & Huffman (research, resources, and the "appendix" line under soldering ventilation) | Removed | | [Open Library: no such title](https://openlibrary.org/search?title=Complete+Book+of+Stained+Glass) |
| stained-glass: *Advanced Stained Glass Techniques*, Johnston (research, resources) | Removed | | [Open Library: no such title by Johnston](https://openlibrary.org/search?title=Advanced+Stained+Glass+Techniques&author=Johnston) |
| stained-glass: *The Ultimate Guide to Lead Came*, Payne (resources) | Removed | | [Open Library: no such title](https://openlibrary.org/search?title=Ultimate+Guide+to+Lead+Came) |
| stained-glass: *The Art of Stained Glass*, Raguin (resources) | Corrected title | *The History of Stained Glass: The Art of Light, Medieval to Contemporary* | [Open Library edition](https://openlibrary.org/books/OL3363678M) |
| stained-glass: *Tiffany's Glass Mosaics*, Duncan (resources) | Corrected authors; description no longer mentions the studio's business | Conway & Parrott (eds.), Corning Museum of Glass, 2017 | [Open Library edition](https://openlibrary.org/books/OL26925616M) |
| leathercraft: *Carving Leather*, Stohlman (research, resources) | Corrected title; description cut to what could be supported | *How to Carve Leather* | [Open Library edition](https://openlibrary.org/books/OL9829074M) |
| leathercraft: *How to Dye Leather*, Gronski (research, resources) | Removed | | [Open Library: no such title](https://openlibrary.org/search?title=How+to+Dye+Leather); [Weaver's page of that name](https://weaverleathersupply.com/pages/how-to-dye-leather) names Chuck Dorsett |

*Figure Carving Finesse* (leathercraft), which the script left unchecked, was **kept**: [Google Books](https://books.google.com/books/about/Figure_Carving_Finesse.html?id=J5U0AAAACAAJ)
lists it as Al Stohlman's, Tandy Leather, 1982.

A script re-run over the four domains no longer flags any of the nine. It still flags *Tao Te Ching* and
*Zhuangzi* (the same names in another script or romanisation) and leaves *Figure Carving Finesse*
unchecked.

## Hand review of the flagged items

The script's raw output (below) overstates errors: it flagged 11 `research.md` and 17 `resources.md`
items, of which 5 and 9 held up. The review was done by the AI agent that ran the audit. "Searched"
rows were looked up with a web search; "known" rows rest on the reviewer's own bibliographic knowledge
and were not looked up.

### Confirmed errors

| Domain, lines | Cited as | Finding | Basis |
|---|---|---|---|
| glaciology research 43, resources 8 | *The Physics of Glaciers*, Hooke | Wrong: that title is Paterson's (later Cuffey & Paterson). Hooke wrote [*Principles of Glacier Mechanics*](https://assets.cambridge.org/97811084/27340/frontmatter/9781108427340_frontmatter.pdf) | Searched for Hooke's book; Paterson per Open Library |
| eastern-philosophy resources 245 | *Buddhist Modernism*, Robert Sharf | No such book located. [*The Making of Buddhist Modernism*](https://search.worldcat.org/oclc/216938497) is McMahan's; Sharf wrote an article with the phrase in its title (known) | Searched |
| stained-glass research 23, resources 7 | *The Complete Book of Stained Glass*, Wardell & Huffman | No such work located. Wardell co-wrote [*Introduction to Stained Glass*](https://booksrun.com/9780919985049-introduction-to-stained-glass-a-step-by-step-teaching-manual) | Searched |
| stained-glass research 25, resources 11 | *Advanced Stained Glass Techniques*, Michael Johnston | No such work located among [Johnston's books](https://www.simonandschuster.com/books/Making-Stained-Glass-Panels/Michael-Johnston/9780811736381) | Searched |
| stained-glass resources 13 | *The Ultimate Guide to Lead Came*, Vicki Payne | No trace of the title | Searched |
| stained-glass resources 148 | *The Art of Stained Glass*, Raguin | Wrong title: nearest is [*The History of Stained Glass: The Art of Light*](https://www.irishtimes.com/news/rediscovering-the-art-of-the-light-fantastic-1.401494) | Searched |
| stained-glass resources 150 | *Tiffany's Glass Mosaics*, Alastair Duncan | Wrong author: [Conway and others, 2017](https://booksdirect.com.au/tiffanys-glass-mosaics/kelly-a-conway/book_9780872902107.htm) | Searched |
| leathercraft research 36, resources 7 | *Carving Leather*, Al Stohlman | Wrong title: no book of this name located; Open Library holds Stohlman's *How to Carve Leather* and other carving titles | Searched; Open Library |
| leathercraft research 38, resources 10 | *How to Dye Leather*, Chris Gronski | No such work or author located. Weaver's [guide of that name](https://weaverleathersupply.com/pages/how-to-dye-leather) is presented by someone else | Searched |

### False alarms (the citation is acceptable)

| Item | Why it was flagged | Basis |
|---|---|---|
| Patrick, *Intermediate Counting & Probability*, cited with the series name first | Matcher: the series name matched another book | Open Library verified the plain title in `resources.md` |
| Morris, *Combinatorics* ("Open Textbook: Combinatorics", Lethbridge) | Parser: the entry describes the book instead of naming it | [Searched](https://www.cs.uleth.ca/~morris/Combinatorics/Combinatorics.html) |
| Guichard, *An Introduction to Combinatorics and Graph Theory* (×2) | Open textbook missing from the indexes | [Searched](https://whitman.edu/mathematics/cgt_online) |
| Fong & Spivak, *Seven Sketches…* with the subtitle | The publisher puts the subtitle first | [Searched](https://www.cambridge.org/core/product/identifier/9781108668804/type/book) |
| *The Mathematics of Origami* (Cambridge) | O'Rourke's book, missing from Open Library | [Searched](https://blackwells.co.uk/bookshop/product/The-Mathematics-of-Origami-by-Joseph-ORourke/9781009687355) |
| Anderson, *Essentials of Linguistics* | Open textbook missing from Open Library | [Searched](https://ecampusontario.pressbooks.pub/essentialsoflinguistics2/) |
| Mill 1861, Kant 1785, Singer 1972, Foot 1978 (×6) | Original publication year; the index lists later editions | Known |
| *Zhuangzi*, by "Chuang Tzu" | Two romanisations of one name | Known |

Two more items could not be judged by the script because the record found lacked an author:
*Figure Carving Finesse* (×2, which a search places in Stohlman's catalogue). Neither is counted as an
error.

## What this suggests for the other domains

The rate is low in maths and humanities and high in the two crafts domains with errors. Before choosing
between repair and rebuild, run the script over all crafts and practical-skill domains: the four here
are too few to say whether the whole group is affected. The raw flags cannot be removed automatically,
since about half were false alarms.

## Method and reproducing it

- **Sample.** In each of maths, sciences, humanities and crafts, the first four of a hand-listed pool
  of 20 to 34 bulk-built domains, ordered by `sha256("301:<slug>")`; plus all five domains added to git
  individually. The list is `SAMPLE` in `scripts/audit-citations.js`.

<details><summary>The four pools</summary>

- **maths** (20): algebraic-geometry, algebraic-topology, combinatorics-and-counting, differential-geometry, ergodic-theory, fractal-geometry, game-theory, geometric-group-theory, graph-theory, knot-theory, lie-groups-and-lie-algebras, logic, mathematics-of-voting, measure-theory, probability-theory, recreational-mathematics, representation-theory, surreal-numbers, tilings-and-tessellations, topology
- **sciences** (34): astrobiology, astrophysics, atmospheric-chemistry, behavioral-ecology, classical-mechanics, climate-science, condensed-matter-physics, cosmology, crystallography, ecology, electromagnetism, entomology, epigenetics, evolutionary-biology, fluid-dynamics, genetics-and-genomics, glaciology, hydrology, immunology, marine-biology, molecular-biology, mycology, neuroscience, nuclear-physics, oceanography, paleontology, particle-physics, plasma-physics, plate-tectonics, quantum-mechanics, seismology, soil-science, thermodynamics, volcanology
- **humanities** (29): ancient-greek-philosophy, anthropology, art-history, bioethics, eastern-philosophy, epistemology, ethics, ethnomusicology, film-theory, history-of-jazz, history-of-mathematics, history-of-photography, history-of-spice-trade, history-of-technology, history-of-timekeeping, linguistics, literary-criticism, narrative-theory, paleography, philosophy-of-language, philosophy-of-mind, philosophy-of-science, pirate-history, poetry, rhetoric-and-persuasion, semiotics, the-essay, translation-studies, world-mythology
- **crafts** (20): beekeeping, blacksmithing, bonsai, bookbinding, calligraphy, ceramics-glazing, cheese-science, chocolate, distillation, knife-making, leathercraft, luthiery, mechanical-watch-repair, mushroom-cultivation, neon-sign-fabrication, papermaking, stained-glass, taxidermy, tea, traditional-joinery

</details>
- **Citations.** The script parses list entries that name a work (title with authors, or a year or
  publisher under a book or paper heading). An entry that gives only a title (`OpenStax
  Microbiology`) or only authors is not counted. `mycology/research.md` yields none; the three books
  counted for `mycology` are in its `resources.md`. In `resources.md`, an entry under a book heading
  is a book even when it links a copy on arXiv, unless it labels itself a paper, essay or article.
- **Sources.** `research.md`: Semantic Scholar, arXiv, OpenAlex, then Open Library (books ask Open
  Library first). `resources.md` books: Open Library only.
- **Limits.** Requests are spaced per service, cached on disk, and sent with the User-Agent
  `OpenTutor content audit`. Without a key, OpenAlex allows about 100 title searches a day; a lookup
  that fails leaves the item `unchecked`, and a re-run asks again.

```bash
node scripts/audit-citations.js --out docs/content-audit.md          # the sample
node scripts/audit-citations.js stained-glass tea                    # chosen domains, to stdout
```

A re-run replaces only the raw output below. The rest of this file is hand-written.

## Parser limits

Known cases in the sample that the script leaves out or reads imperfectly. The list comes from reading
the unparsed list items by eye, so it may be incomplete. Left-out works are in none of the rates.

- **Headings.** A list under a heading about people, communities, connections, topics and the like is
  skipped even when it names books: `ethics/resources.md` 163, 181, 216; `eastern-philosophy/resources.md`
  178, 190, 196; `atmospheric-chemistry/resources.md` 162–164; `immunology/resources.md` 236–238;
  `game-theory/resources.md` 152; `mycology/resources.md` 93, 186–199. Books named inside a person's
  entry are skipped too (`ethics/resources.md` 107–148, `surreal-numbers/resources.md` 79).
- **Books under other headings.** Alling's book under a papers heading
  (`surreal-numbers/resources.md:57`) is skipped.
- **Formats.** Not read: a title after a descriptive bold label (`mycology/resources.md` 186–199),
  several titles after one italic label (`mycology/resources.md:137`), and a title with a publisher but
  no author outside a book list (`stained-glass/resources.md:152`, `distillation/research.md:62`).
- **No author or no title.** Title-only entries (`mycology/resources.md:7`,
  `combinatorics-and-counting/resources.md:13`, `eastern-philosophy/resources.md:6`) and author-only
  entries (`linguistics/research.md:28`) are not counted.
- **Paper or book.** Only "(paper)", "(essay)" or "(article)", alone or after "original", "seminal",
  "classic", "survey" or a year, marks a paper. Other wordings in a book list would count as books. In
  `research.md`, books under "Highly Cited Works" are labelled papers; this changes only the order the
  indexes are asked in.
- **Names.** A surname that is also a publisher word is dropped (Blackwell,
  `mycology/resources.md:9`), and in "Anita & Seymour Isenberg" the first author is read as just
  "Anita" (`stained-glass` research 24, resources 9). One matching author is enough to verify, and
  neither entry was flagged.
- **Titles.** A series name before the title stays in it
  (`combinatorics-and-counting/research.md:19`), and a description can be taken for a title (line 21).

## Raw script output

<!-- audit:start -->
### research.md citations (all indexes)

| Domain group | Cited | Checked | Verified | Wrong metadata | Not found | Error rate |
|---|--:|--:|--:|--:|--:|--:|
| maths | 26 | 26 | 23 | 1 (4%) | 2 (8%) | 12% |
| sciences | 9 | 9 | 8 | 1 (11%) | 0 (0%) | 11% |
| humanities | 35 | 35 | 32 | 3 (9%) | 0 (0%) | 9% |
| crafts | 15 | 14 | 10 | 0 (0%) | 4 (29%) | 29% |
| **All** | 85 | 84 | 73 | 5 (6%) | 6 (7%) | 13% |

| Build | Cited | Checked | Verified | Wrong metadata | Not found | Error rate |
|---|--:|--:|--:|--:|--:|--:|
| bulk | 55 | 54 | 43 | 5 (9%) | 6 (11%) | 20% |
| individual | 30 | 30 | 30 | 0 (0%) | 0 (0%) | 0% |

### resources.md books (Open Library)

| Domain group | Cited | Checked | Verified | Wrong metadata | Not found | Error rate |
|---|--:|--:|--:|--:|--:|--:|
| maths | 30 | 30 | 27 | 0 (0%) | 3 (10%) | 10% |
| sciences | 14 | 14 | 13 | 1 (7%) | 0 (0%) | 7% |
| humanities | 40 | 40 | 34 | 4 (10%) | 2 (5%) | 15% |
| crafts | 23 | 22 | 15 | 2 (9%) | 5 (23%) | 32% |
| **All** | 107 | 106 | 89 | 7 (7%) | 10 (9%) | 16% |

| Build | Cited | Checked | Verified | Wrong metadata | Not found | Error rate |
|---|--:|--:|--:|--:|--:|--:|
| bulk | 89 | 88 | 73 | 7 (8%) | 8 (9%) | 17% |
| individual | 18 | 18 | 16 | 0 (0%) | 2 (11%) | 11% |

### Per domain

| Domain | Group | Build | research.md: errors / checked (cited) | resources.md: errors / checked (cited) |
|---|---|---|--:|--:|
| surreal-numbers | maths | bulk | 0 / 5 (5) | 0 / 5 (5) |
| graph-theory | maths | bulk | 0 / 1 (1) | 0 / 1 (1) |
| combinatorics-and-counting | maths | bulk | 3 / 4 (4) | 1 / 3 (3) |
| game-theory | maths | bulk | 0 / 1 (1) | 0 / 6 (6) |
| optimal-transport | maths | individual | 0 / 4 (4) | 0 / 4 (4) |
| category-theory | maths | individual | 0 / 5 (5) | 1 / 6 (6) |
| mathematics-of-juggling | maths | individual | 0 / 3 (3) | 0 / 1 (1) |
| origami-mathematics | maths | individual | 0 / 3 (3) | 1 / 4 (4) |
| atmospheric-chemistry | sciences | bulk | 0 / 3 (3) | 0 / 3 (3) |
| glaciology | sciences | bulk | 1 / 3 (3) | 1 / 5 (5) |
| immunology | sciences | bulk | 0 / 3 (3) | 0 / 3 (3) |
| mycology | sciences | bulk | 0 / 0 (0) | 0 / 3 (3) |
| linguistics | humanities | bulk | 0 / 2 (2) | 1 / 3 (3) |
| ethics | humanities | bulk | 3 / 6 (6) | 3 / 10 (10) |
| eastern-philosophy | humanities | bulk | 0 / 9 (9) | 2 / 18 (18) |
| film-theory | humanities | bulk | 0 / 3 (3) | 0 / 6 (6) |
| behavioral-economics | humanities | individual | 0 / 15 (15) | 0 / 3 (3) |
| beekeeping | crafts | bulk | 0 / 4 (4) | 0 / 4 (4) |
| stained-glass | crafts | bulk | 2 / 3 (3) | 5 / 6 (6) |
| distillation | crafts | bulk | 0 / 3 (3) | 0 / 6 (6) |
| leathercraft | crafts | bulk | 2 / 4 (5) | 2 / 6 (7) |

### Every item not verified

| Where | Cited as | Result | What the index holds |
|---|---|---|---|
| combinatorics-and-counting/research.md:19 | Art of Problem Solving: Intermediate Counting & Probability · David Patrick | wrong author | The Art of Problem Solving, by Richard Rusczyk, Sandor Lehoczky (Open Library) |
| combinatorics-and-counting/research.md:21 | Open Textbook: Combinatorics | not-found |  |
| combinatorics-and-counting/research.md:22 | An Introduction to Combinatorics and Graph Theory · David Guichard | not-found |  |
| combinatorics-and-counting/resources.md:19 | An Introduction to Combinatorics and Graph Theory · David Guichard | not-found |  |
| category-theory/resources.md:13 | Seven Sketches in Compositionality: An Invitation to Applied Category Theory · Brendan Fong, David Spivak · 2019 | not-found |  |
| origami-mathematics/resources.md:19 | The Mathematics of Origami | not-found |  |
| glaciology/research.md:43 | The Physics of Glaciers · Hooke | wrong author | The physics of glaciers, by W. S. B. Paterson (Open Library) |
| glaciology/resources.md:8 | The Physics of Glaciers · Roger LeB. Hooke | wrong author | The physics of glaciers, by W. S. B. Paterson (Open Library) |
| linguistics/resources.md:13 | Essentials of Linguistics · Catherine Anderson | not-found |  |
| ethics/research.md:64 | Utilitarianism · Mill · 1861 | wrong year | Utilitarianism, 53 years from 1863 to 2022 (Open Library) |
| ethics/research.md:65 | Grounding for the Metaphysics of Morals · Kant · 1785 | wrong year | GROUNDING FOR THE METAPHYSICS OF MORALS, 6 years from 1981 to 2020 (Open Library) |
| ethics/research.md:67 | Famine, Affluence, and Morality · Singer · 1972 | wrong year | Famine, affluence, and morality, 6 years from 1986 to 2022 (Open Library) |
| ethics/resources.md:19 | Utilitarianism · John Stuart Mill · 1861 | wrong year | Utilitarianism, 53 years from 1863 to 2022 (Open Library) |
| ethics/resources.md:20 | Grounding for the Metaphysics of Morals · Immanuel Kant · 1785 | wrong year | GROUNDING FOR THE METAPHYSICS OF MORALS, 2010, 2011, 2016, 2018 (Open Library) |
| ethics/resources.md:256 | Virtues and Vices · Philippa Foot · 1978 | wrong year | Virtues and Vices, 1981, 2002, 2003 (Open Library) |
| eastern-philosophy/resources.md:23 | Zhuangzi · Chuang Tzu | wrong author | Zhuangzi, by Zhuangzi (Open Library) |
| eastern-philosophy/resources.md:245 | Buddhist Modernism · Robert Sharf | not-found |  |
| stained-glass/research.md:23 | The Complete Book of Stained Glass · Randy Wardell, Judy Huffman | not-found |  |
| stained-glass/research.md:25 | Advanced Stained Glass Techniques · Michael Johnston | not-found |  |
| stained-glass/resources.md:7 | The Complete Book of Stained Glass · Randy Wardell, Judy Huffman | not-found |  |
| stained-glass/resources.md:11 | Advanced Stained Glass Techniques · Michael Johnston | not-found |  |
| stained-glass/resources.md:13 | The Ultimate Guide to Lead Came · Vicki Payne | not-found |  |
| stained-glass/resources.md:148 | The Art of Stained Glass · Virginia Chieffo Raguin | wrong author | Art of Stained Glass, by Chris Peterson (Open Library) |
| stained-glass/resources.md:150 | Tiffany's Glass Mosaics · Alastair Duncan | wrong author | Tiffany's glass mosaics, by Kelly A. Conway (Open Library) |
| leathercraft/research.md:36 | Carving Leather · Al Stohlman | not-found |  |
| leathercraft/research.md:37 | Figure Carving Finesse · Al Stohlman | unchecked | Open Library: title found, no author on record |
| leathercraft/research.md:38 | How to Dye Leather · Chris Gronski | not-found |  |
| leathercraft/resources.md:7 | Carving Leather · Al Stohlman | not-found |  |
| leathercraft/resources.md:8 | Figure Carving Finesse · Al Stohlman | unchecked | Open Library: title found, no author on record |
| leathercraft/resources.md:10 | How to Dye Leather · Chris Gronski | not-found |  |
<!-- audit:end -->
