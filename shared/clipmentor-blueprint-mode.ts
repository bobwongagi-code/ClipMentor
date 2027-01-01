export const V3_PROTOCOL_HASH='5ecb3742e15e9554ad076aaeb59e8ea8bdc9a09d4d1885e50e9e55e0a44cd995';
export type BlueprintBinding={blueprintMode?:'v2'|'v3';protocolHash?:string};
export function validBlueprintBinding(input:{blueprintMode?:unknown;protocolHash?:unknown}) {
  return input.blueprintMode==='v3'?input.protocolHash===V3_PROTOCOL_HASH:
    (input.blueprintMode===undefined||input.blueprintMode==='v2')&&input.protocolHash===undefined;
}
export function sameBlueprintMode(a:BlueprintBinding,b:BlueprintBinding) {
  return validBlueprintBinding(a)&&validBlueprintBinding(b)&&(a.blueprintMode??'v2')===(b.blueprintMode??'v2');
}
export function requestedBlueprintMode(value:unknown) {
  if(value===undefined||value==='v2')return 'v2';
  if(value==='v3')return 'v3';
  throw Error('blueprint_mode_invalid');
}
