---
title: Design
does: Shows what people will see before it is built, and keeps everything looking like one product
owner: ""
kinds:
  screens:
    what: How a flow's screens look, in every state
    folder: true
    needs: [screens]     # the header lists the screens it shows, by their id in product/screens.yaml
    sections:
      Goal: What the person in front of the screen wants to get done
      Screens: The files, and which screen of product/screens.yaml each one shows
      Choices: What you decided and why, in words a non-designer follows
      Open questions: And who answers them
  asset:
    what: A banner, a thumbnail, an icon or another picture
    folder: true
    goes_out: true
    sections:
      Where it appears: Place, size, light or dark background
      Message: The one thing someone takes away in two seconds
      Text on it: The exact words
      Files: Each file, and the text that describes it to someone who cannot see it
  review:
    what: What gets in people's way on a screen that exists
    dated: true
    sections:
      Screen: Which one, on which device, and what the person is trying to do
      Findings: What happens, whom it stops, how to fix it. Worst first
      Next: What becomes a change, and who does it
---
# Design

## Ask for things like
"Show me how the top-up screen could look." "Make a banner for the launch." "People get lost in settings. Why?"

## How we do it
1. Read `product/screens.yaml` (which screens and states exist), the flow's spec, `work/facts/look.md` and
   `work/facts/voice.md`. If the app has code, its components and colors win over the document.
2. Draw screens as plain HTML, one self-contained file per screen (no downloads, no outside fonts), next to the README. Put each
   state in `<section data-screen="SCR-..." data-state="...">` with the exact names from `product/screens.yaml`, and list the
   screens in the header: `screens: [SCR-...]`. The check fails while a state is missing, because the forgotten ones are
   always loading, empty, error and "no permission".
3. Use real words and real lengths, never "Lorem ipsum": the longest name, the largest amount, zero items, one, a hundred.
4. Look at it before showing it: `node tools/kit/show.mjs <file>` takes pictures as on a phone and on a computer, every state side by
   side, and names what people trip over: too wide, too faint, too small to press. Open the pictures yourself and fix what you see.
   Someone in the browser cannot open the page: make the pictures with `--out work/design/<name>`, show them in the README
   (`![...](<file>-390.png)`), push, and give them the link to that README on your branch.
5. If nobody has set a direction, draw two or three that really differ, each in its normal state only, in one file:
   `data-state="default" data-option="A"`. A person picks one, and that one gets every state.
6. Once a direction is picked, a new screen or state goes into `product/screens.yaml` in the same change, and its id into the header here.
   Building it is `/build`.
7. A banner or a thumbnail: draw it as one HTML or SVG file, and make the picture with
   `node tools/kit/show.mjs <file> --size 1200x630 --out work/design/<name>/<name>.png`. Made with an image tool instead: keep the
   prompt in "Files". No real people, no other company's logo or style.

## Fresh eyes ask
- Can you tell within five seconds what this screen is for, and what to press?
- Is the text readable (contrast of at least 4.5 to 1), and every button at least 44 pixels high?
- Does it work with the keyboard alone, and without color?
- What does the person see when it fails, and does it say what to do next?

## A person does
Picks the direction, and says yes to the final look.

## What we learned
