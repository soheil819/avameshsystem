/** A failed/expired browser clipboard request must never hide the text to copy. */
export function selectCopyField(field:HTMLInputElement) {
  field.focus({preventScroll:true});
  field.select();
}

export async function tryCopyText(value:string,field?:HTMLInputElement,isCurrent=()=>true):Promise<boolean> {
  if(!value||!isCurrent())return false;
  try {
    if(navigator.clipboard?.writeText&&navigator.userActivation?.isActive!==false) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Older/restricted contexts can still support direct selection during a click.
  }
  if(!field||!isCurrent()||field.value!==value)return false;
  selectCopyField(field);
  if(navigator.userActivation?.isActive===false)return false;
  try { return document.execCommand('copy'); } catch { return false; }
}
