import { PageAction } from '../page/page-action';
import type { PageActionType } from '../page/page-action';
import type { PageRouter } from '../page/page-router';
import { matchTarget } from '../page/page-targets';
import { ScreenElementKind } from './screen-element-kind';
import type { ScreenRegistry } from './screen-registry';
import type { ScreenTarget } from './screen-target';
import { PageToolError } from '../page/page-tool-error';

/** What one call asks for, already checked against the offered actions. */
interface ScreenCall {
  readonly action: PageActionType;
  readonly target: string | undefined;
  readonly value: string | undefined;
  readonly maxCharacters: number;
  readonly maxTargets: number;
  readonly router: PageRouter | undefined;
  readonly where: () => Record<string, unknown>;
}

const LINKS = [ScreenElementKind.Link];
const BUTTONS = [ScreenElementKind.Button];
const FIELDS = [ScreenElementKind.Field];
const SCROLLERS = [ScreenElementKind.Scroller];
const DOWN = 'down';
const names = (targets: readonly ScreenTarget[]): string[] => targets.map((target) => target.name);

/**
 * The page pack's actions, answered from a `ScreenRegistry` instead of a DOM.
 *
 * @remarks
 * - **The same actions and the same answers** as the DOM path, so the model,
 *   the tool's description and an app's tests do not care which one ran.
 * - **`back` is not here**: it is the router's on every platform, and the
 *   caller handles it before choosing a source.
 * - **Scrolling picks the first visible scroller** unless one is named: a
 *   screen almost always has exactly one, and "scroll down" names none.
 */
export async function runOnScreen(screen: ScreenRegistry, call: ScreenCall): Promise<Record<string, unknown>> {
  const { action, target, value, maxTargets } = call;
  const targets = (kinds: Parameters<ScreenRegistry['targets']>[0]): ScreenTarget[] => screen.targets(kinds, maxTargets);

  if (action === PageAction.Read) return { ok: true, ...call.where(), text: screen.read(call.maxCharacters) };

  if (action === PageAction.List) {
    return { ok: true, ...call.where(), links: names(targets(LINKS)), buttons: names(targets(BUTTONS)), fields: names(targets(FIELDS)) };
  }

  if (action === PageAction.Scroll) {
    const scrollers = targets(SCROLLERS);
    const scroller = (target === undefined ? undefined : matchTarget(scrollers, target)) ?? scrollers[0];
    if (scroller === undefined) return { ok: false, error: PageToolError.NothingToScroll };
    const way = value ?? DOWN;
    scroller.element.scroll?.(way);
    return { ok: true, scrolled: way };
  }

  if (target === undefined) return { ok: false, error: PageToolError.MissingTarget };

  if (action === PageAction.Navigate) {
    const links = targets(LINKS);
    const link = matchTarget(links, target);
    if (link !== undefined) {
      link.element.press?.();
      return { ok: true, followed: link.name, ...call.where() };
    }
    if (call.router === undefined) return { ok: false, error: PageToolError.NoMatch, links: names(links) };
    await call.router.go(target);
    return { ok: true, followed: target, ...call.where() };
  }

  if (action === PageAction.Press) {
    const pressable = [...targets(BUTTONS), ...targets(LINKS)];
    const found = matchTarget(pressable, target);
    if (found === undefined) return { ok: false, error: PageToolError.NoMatch, buttons: names(pressable) };
    found.element.press?.();
    return { ok: true, pressed: found.name, ...call.where() };
  }

  if (value === undefined) return { ok: false, error: PageToolError.MissingValue };
  const fields = targets(FIELDS);
  const field = matchTarget(fields, target);
  if (field === undefined) return { ok: false, error: PageToolError.NoMatch, fields: names(fields) };
  field.element.setValue?.(value);
  return { ok: true, field: field.name, ...(field.element.isSecret?.() === true ? {} : { value }) };
}
