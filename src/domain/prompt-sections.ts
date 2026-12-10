// FILE: src/domain/prompt-sections.ts
// LAYER: 1 - Domain
// PURPOSE: Render titled prompt sections in a fixed order, leaving out any empty section entirely.
// ALLOWED IMPORTS: ../contracts/config.ts (PromptSectionKey, PromptCopyConfig)
// FORBIDDEN IMPORTS: src/contracts/seams/*; src/application/*; src/infrastructure/*; src/presentation/*; src/wiring/*; every npm or node package; Date, Math.random, crypto, setTimeout, process.env
// INPUTS: sections: ReadonlyArray<{ key: PromptSectionKey; body: string | readonly string[] }> (in the order the builder wants them); headings: PromptCopyConfig['sectionHeadings']
// OUTPUTS: string (sections joined by one blank line; '' when every section is empty)
// STATUS: AUDITED

// SIGNATURE: renderSections(sections: ReadonlyArray<{ key: PromptSectionKey; body: string | readonly string[] }>, headings: PromptCopyConfig['sectionHeadings']): string

// STEP 1: For each section: if body is an array, drop entries that are '' after trim, then join the rest as one line each. If body is a string, trim it.
// STEP 2: If the resulting body is '' -> omit the section completely: no heading, no 'none', no placeholder, no blank line.
// STEP 3: Otherwise emit headings[key] on its own line followed by the body.
// STEP 4: Join the emitted sections with one blank line. Never reorder what the builder passed.
// STEP 5: Never add text of its own: every heading comes from PromptCopyConfig.sectionHeadings (every PromptSectionKey, including candidate, parent_share and heavy_share, has one); the file holds no copy.
// STEP 6: Pure string assembly; cannot fail.
