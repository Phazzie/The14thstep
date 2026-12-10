<!--
FILE: src/presentation/components/CrisisBanner.svelte
LAYER: 4 - Presentation
PURPOSE: Show the crisis resources.
ALLOWED IMPORTS: src/contracts/* (types only); sibling files in src/presentation/components/ and src/presentation/client/
FORBIDDEN IMPORTS: src/domain/*, src/application/*, src/infrastructure/*, src/wiring/*, $env/*, process.env, any *.server.ts file
INPUTS: props: crisisPanel (CrisisPanelView)
OUTPUTS: A banner that is always rendered with its title and every resource line visible
STATUS: AUDITED

STEP 1: Always render the banner on every page, error pages included. It is never hidden, dismissed or removed.
STEP 2: Render title and every resourceLines entry exactly as given (988 call or text, Crisis Text Line 741741, SAMHSA 1-800-662-4357, 911 for immediate danger). Copy comes from the scripted crisis config via page data; this component holds no numbers of its own.
STEP 3: Render phone numbers as tel: links and the text line as an sms: link.
STEP 4: The helpline numbers are ALWAYS visible, collapsed or not. Collapsed (crisisPanel.expanded false): a compact single block with the title and every resource line. Expanded (true): the same lines with the expanded crisis styling and title emphasis, role="region" with an accessible name. Collapsing may shorten surrounding text only; it never puts a number behind a click.
STEP 5: Once expanded is true for this meeting, keep it expanded (the server value is monotonic; the component never collapses it on its own).
-->
