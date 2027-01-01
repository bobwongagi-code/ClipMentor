export const V3_PROTOCOL_HASH='0f3441bd3e3cdfbc9fe5c8333c3247fcba648777de5e84fcadb5b934b36a39ba';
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
