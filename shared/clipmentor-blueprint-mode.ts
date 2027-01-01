export const V3_PROTOCOL_HASH='bc16a8808fd5eb9267c52c3f0853a15086b3b385d3a904466c3b52b01f87f851';
export type BlueprintBinding={blueprintMode?:'v2'|'v3';protocolHash?:string};
export function validBlueprintBinding(input:{blueprintMode?:unknown;protocolHash?:unknown}) {
  return input.blueprintMode==='v3'?input.protocolHash===V3_PROTOCOL_HASH:
    (input.blueprintMode===undefined||input.blueprintMode==='v2')&&input.protocolHash===undefined;
}
export function sameBlueprintMode(a:BlueprintBinding,b:BlueprintBinding) {
  return validBlueprintBinding(a)&&validBlueprintBinding(b)&&(a.blueprintMode??'v2')===(b.blueprintMode??'v2');
}
export function requestedBlueprintMode(value:unknown) {
  if(value===undefined||value==='v3')return 'v3';
  if(value==='v2')return 'v2';
  throw Error('blueprint_mode_invalid');
}
