export const SIDEBAR_WIDTH = { expanded: 248, collapsed: 72 } as const;

/** Legacy width values are ignored; the preference controls both rail and content layout. */
export function decodeSidebarPreference(raw: string | null): boolean {
  if(!raw)return false;
  try {
    const value:unknown=JSON.parse(raw);
    return Boolean(value&&typeof value==="object"&&"collapsed" in value&&value.collapsed===true);
  } catch {
    return false;
  }
}

export function encodeSidebarPreference(collapsed:boolean):string {
  return JSON.stringify({collapsed,width:collapsed?SIDEBAR_WIDTH.collapsed:SIDEBAR_WIDTH.expanded});
}

export function sidebarPreferenceKey(account:string):string {
  return "repopilot-sidebar:"+account.toLowerCase();
}
