// Reviewed native world mutations; source-compatible progress is retained separately.
export type StoryWorldChange =
  | { readonly event:"discoverPort"|"reserveScriptedPort"|"signPatronContract"|"equipItem"|"activatePerson"|"enableFlagshipCannonClass"; readonly entity:number }
  | { readonly event:"blockadeNation"; readonly entity:number; readonly rival:number }
  | { readonly event:"changeLuck"; readonly entity:number; readonly delta:10|-10 };

export function storyWorldChangeField(change:StoryWorldChange):{
  collection:string;property:string;mask?:number;delta?:number
}{
  switch(change.event){
    case "discoverPort":return {collection:"ports",property:"region",mask:16};
    case "reserveScriptedPort":return {collection:"ports",property:"region",mask:32};
    case "signPatronContract":return {collection:"nobles",property:"flags",mask:16};
    case "equipItem":return {collection:"items",property:"kindFlags",mask:16};
    case "activatePerson":return {collection:"persons",property:"face",mask:32};
    case "enableFlagshipCannonClass":return {collection:"heroShip",property:"flags",mask:4};
    case "blockadeNation":return {collection:"countries",property:"treaties["+change.rival+"]",mask:16};
    case "changeLuck":return {collection:"persons",property:"stats[7]",delta:change.delta};
  }
}
