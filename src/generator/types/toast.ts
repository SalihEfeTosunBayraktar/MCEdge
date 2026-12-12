import { toastStyle, toastTextKey, toastTitleKey } from "../../elements/toastLayout.ts";
import type { TypeModule } from "../typeModule.ts";

/**
 * Toast elements (Q289) are data: src/generator/toasts.ts writes them into assets/<modid>/toasts.json and one HUD
 * renderer draws them all. Each element adds the lang entries of its designed title and text, so they can be translated.
 */
export default {
  element: (element, env) => {
    const style = toastStyle(element);
    return {
      lang: {
        ...(style.title ? { [toastTitleKey(env.modId, element.id)]: style.title } : {}),
        ...(style.text ? { [toastTextKey(env.modId, element.id)]: style.text } : {}),
      },
    };
  },
} satisfies TypeModule;
