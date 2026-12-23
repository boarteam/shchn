# shchn docs

- [Developing shchn](development.md): setup, code layout, how to change the prompt or add a speech-to-text provider, what a pull request needs.
- [Debugging shchn](debugging.md): the tools in `tools/`, quick checks, and case studies of real problems (no audio, late updates, wrong transcripts, Ctrl+C) with the tool that found each.
- [NestJS visualizations](nestjs-visualizations.md): the visual language for NestJS (first draft): the two views, the application model, which component draws what, how a picture is built in Figma, and the viewer that explores a real application.
- [Pictures of a system, drawn from data](system-pictures.md): the model, the views, the placement, drawing in Figma, the SVG.
- [The `shchn` skill](../skills/shchn/SKILL.md): how a Claude session draws a project's pictures with shchn, reading shchn's rules and the project's own (`.shchn/rules.md`), which may replace shchn's one by one. Link its folder into `~/.claude/skills/` to use it.
- [NestJS visualizations: decisions](decisions/nestjs-visualizations.md): why React Flow and ELK, why applications are shown folded, why a provider of another module is a reference.

Plans in progress (temporary, each deleted when done):

- [NestJS visualizations](plans/nestjs-visualizations.md): a drawn form for every NestJS concept, then our Nest applications drawn with it.

The project overview and usage are in the [main README](../README.md).
