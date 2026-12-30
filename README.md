# Uday Gupta: a portfolio you drive

**Drive it: <https://uday-gupta.vercel.app>**

![A black and orange race coupe on a valley road, passing a milestone that reads build( )](assets/preview.jpg)

A valley whose road is a tree. You drive it depth-first, from sunrise to night, and every stop holds one thing: a degree, a chess medal, four coding profiles, two projects, two jobs, the skills, and a way to get in touch. In a hurry? Press **R** for the plain résumé.

Everything runs in the browser: three.js, WebGL 2 and plain JavaScript modules. There is no build step.

## Run it

Browsers do not load modules from `file://`, so use any small web server in this folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Put it online

The live copy runs on Vercel, and every push to `main` goes online there by itself. It is a static site, so any other host that serves this folder as it is will do too.

- **Vercel:** import the repository, leave the framework preset on "Other" with no build command, and deploy.
- **GitHub Pages:** Settings, Pages, "Deploy from a branch", branch `main`, folder `/ (root)`. All paths are relative, so a subfolder is fine.

Chat apps and LinkedIn only show a preview picture if its address is written out in full. It is near the top of `index.html`, in three lines: change them if the site moves.

Links can point at one place: `#leetcode` starts the drive just before that stop, `#resume` opens the résumé.

## Change the words

The texts, numbers and links of the cards, the map and the résumé are in `js/content.js`. Three other places repeat some of them:

- `index.html` has the title page and the texts for search engines and link previews.
- `js/world/roads.js` has the names on the road signs.
- The stops in `js/world/stops/` have what is written on boards and buildings there: `leetcode.js`, `codeforces.js`, `codechef.js` and `gfg.js` the ratings, `skills.js` the words on the lanterns.

The road tree (which stop hangs under which junction, and where) is in `js/graph.js`.

The résumé page prints as a clean two-page document. To offer your own PDF as well, put the file into `assets/` and its path into `pdf` near the top of `js/content.js`.

## How it is made

| Folder | What it does |
| --- | --- |
| `js/main.js` | The game: loading, driving, stops, the end |
| `js/ui.js`, `css/` | Everything that is not 3D: title, signs, cards, map, résumé, touch controls |
| `js/game/` | The route as one long depth-first tour, the cameras, input, the glowing trace |
| `js/world/` | Terrain, roads, trees, grass, water, animals, people, cars |
| `js/world/stops/` | One file per stop (`lib.js` and `building.js` hold what they share) |
| `js/gfx/` | Sky and clouds, light, shadows, reflections, post-processing, quality levels, and the queue in front of the driver's shader compiler |
| `js/audio.js` | Engine, wind, water and music, all synthesised: there are no sound files |

Graphics levels are Low, Medium, High and Ultra 4K. Auto picks one from the graphics chip, times a few frames before the title appears, and lowers the resolution if a machine cannot keep up. On a 4K screen with a fast graphics chip it goes up to Ultra by itself.

A reload does not lose the drive: while the tab stays open, the start button offers to carry on from the same place. Nothing is sent anywhere, and there are no cookies or trackers.

## Credits

- [three.js](https://threejs.org) r180, MIT licence. A copy is in `js/vendor/`, so the site needs no other server.
- Ground, bark, stone and wood scans, and the island tree, fern and rock scans: [Poly Haven](https://polyhaven.com), CC0. The jacaranda's trunk and branches come from a scan there too; its leaves and blossoms were modelled for this project, and so were the conifers, needle by needle.
- [Overpass](https://github.com/RedHatOfficial/Overpass) and Overpass Mono, SIL Open Font License 1.1. The licence text is in `assets/fonts/OFL.txt`.
- Three small pieces of shader code, by David Hoskins, Stephen Hill, and Mark Jarzynski and Marc Olano, all MIT licence. They are listed in `THIRD-PARTY.txt`.
- The landmarks, the people, both cars, the terrain, the sky, the sounds and the music were made for this project. The cars are original designs. Company and site names are used only to say where things happened.
