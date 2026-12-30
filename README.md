# ClipMentor

**Turn a shoppable video into a lesson you can use on your next shoot.**

**English** · [简体中文](README_ZH.md)

ClipMentor helps creators and content teams see how a product demonstration answers a buyer’s question. Watch the original moment, hear why it works and take a storyboard to your next shoot.

The standalone [web workspace](web/README.md) connects to the editor and production backend in this repository. Teams can upload materials, review a blueprint, request changes and download approved videos in one place.

## What You Get

| Goal | Output |
| --- | --- |
| See what to keep in frame | **Explained video** with narration paced to the lesson, captions and a closer look at key details through pauses, zooms or side-by-side views |
| Follow the reference while filming | **Source storyboard** recording the original shots, actions and speech in order, separate from suggestions for a new shoot |
| Refine the lesson | **Editable project** with source clips, narration, captions, graphics and a timeline |
| Share the lesson with different creators | **Two versions** with the same opening and lesson, one ending for new contacts and another for existing partners |

## What a Teaching Point Looks Like

Imagine a fabric-cleaning demonstration.

- **Notice** how the camera follows one stain throughout the demonstration.
- **Why it matters** — the viewer can see what happened to the exact spot that was cleaned.
- **Try it** by keeping that spot visible during cleaning, then returning to the same framing for the result.

The lesson separates what the footage shows, what the product claims and what a creator could try next.

## How It Works

1. **Upload the materials.** Add the full reference video, a product image and a collaboration poster.
2. **Review the blueprint.** The Agent proposes teaching points and pairs each explanation with a moment in the original. Check the evidence and filming advice, leave comments on a section or the whole lesson, then confirm the revised blueprint.
3. **Preview both endings.** Watch the lesson with narration, captions and visual emphasis. Flag any changes at the relevant moment and watch the revised version.
4. **Check each video before delivery.** Watch it through, verify the spoken words and captions, and check that the demonstration keeps its original meaning. Confirm each version and download the approved files.

## Getting Started

- Prepare the reference video, product details, target language and intended deliverables using the [Agent-assisted workflow](src/agent/skills/clipmentor/SKILL.md).
- See the [development guide](DEVELOPMENT.md) to run or develop the editor.
- Use the [delivery checklist](src/agent/skills/clipmentor/references/delivery-checklist.md) for final review. When visual references are available, [compare them with exported frames](DEVELOPMENT.md#export-and-reference-comparison).

## Project Status

ClipMentor is in active development. The Agent assists with planning and production. People review the blueprint and give final approval after watching the finished videos. Reliable unattended production and fixed time savings remain unproven.

Projects are stored locally. Configured analysis, transcription, review and voice services may receive task materials. Use only media and services authorized for the task.

## Upstream and License

ClipMentor is a modified version of [OpenChatCut](https://github.com/0xsline/OpenChatCut), by 0xsline and its contributors, and is not an official upstream release. Modification notice updated 2026-12-30.

The application retains [GNU AGPL-3.0-or-later](LICENSE), [Agent Skills attribution](src/agent/skills/NOTICE.md), [font licenses](assets/fonts/LICENSES.md) and applicable third-party notices. See [CLIPMENTOR.md](CLIPMENTOR.md) for provenance and recorded modifications. Upstream installers and releases belong to OpenChatCut.

[Development guide](DEVELOPMENT.md) · [Repository history](CHANGELOG.md) · [ClipMentor issues](https://github.com/bobwongagi-code/ClipMentor/issues)
