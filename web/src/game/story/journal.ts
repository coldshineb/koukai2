// Named journal events are the executable contract. Numeric record codes are
// confined to this persistence adapter; they are not script operands.
export const MIRANDA_MILESTONES = ["signedProfessorContract","acceptedSphinxQuest","acceptedGrailQuest","acceptedPhantomFishQuest","acceptedNewWorldRuinsQuest","acceptedIndiaArtQuest","acceptedJadeBurialQuest","acceptedRareAnimalQuest","reportedSphinx","reportedGrail","reportedPhantomFish","reportedNazcaLines","reportedShivaStatue","reportedJadeBurial","reportedPlatypus","survivedJacobAttack","rescuedSalvador","deliveredSalvadorToAlgiers","rescuedCachupa","acceptedErnstSearch","foundErnst","reportedErnstSafe","professorPurchase","helpedProfessorMakeCurry","heardPietroInMassawa","reunitedPietroMassawa","beganPietroFameContest","acceptedGasparRescue","acceptedPangolinQuest","surpassedPietroFame","heardPietroInNewWorld","metPietroInNewWorld","beganSunStoneSearch","encounteredConquistadorLeader","metPietroInHavana","requestedSalvadorAttack","salvadorDefeatedConquistadors"] as const;
export const SALVADOR_MILESTONES = ["promotedWarrior","promotedChampion","promotedHero","beganPiracy","metLeonor","heardJacobInCeuta","heardAliStockholmDeparture","recalledToAlgiers","acceptedYorkFameContest","wonFameContestAcceptedAliHunt","lostFameContestAcceptedOttomanHunt","heardAliInNorthernEurope","plannedOttomanAmbush","missedAliDeadline","missedOttomanDeadline","reportedAliHunt","reportedOttomanHunt","plannedCatarinaAttack","catarinaEscaped","orderedShylockAttack","commissionedWolfCannon","encounteredOtto","heardGunpowderClue","metGaspar","wonGunpowderDuel","wolfCannonCompleted","attackedNicosia","defeatedShylock","orderedGunpowderDelivery","receivedScaleMap","obtainedDragonScale","obtainedFairyTear","receivedArmorMap","artifactsStolen","encounteredOttoFleet","encounteredIberianAlliance","obtainedLegendaryArmor","killedLeonorInDuel","drewLeonorDuel","foughtHilton","metGasparAgain","reunitedGasparLisbon","heardWolfKidnapped","rescuedWolf","heardYorkInNewWorld"] as const;
export const GUILD_OUTCOMES = ["declined","completed","completedLate","expired","spentCollectedDebt"] as const;
export const ROYAL_EVENTS = ["declined","completed","purchaseGoods","deliverLetter","negotiateTreaty","developAlliedPorts","discoverCuriosity","findItem","defeatFleet"] as const;
export type MirandaMilestone = typeof MIRANDA_MILESTONES[number];
export type SalvadorMilestone = typeof SALVADOR_MILESTONES[number];
export type GuildOutcome = typeof GUILD_OUTCOMES[number];
export type RoyalEvent = typeof ROYAL_EVENTS[number];

export type StoryJournalEntry<E> =
  | {event:"acceptLetterDelivery";destination:E;months:E}
  | {event:"acceptPirateHunt";pirates:E;months:E}
  | {event:"acceptDebtCollection";debtorGivenNameIndex:E;debtorFamilyNameIndex:E;months:E}
  | {event:"acceptTransportContract";destination:E;goods:E;months:E;quantity:E}
  | {event:"acceptPurchaseContract";goods:E;months:E;quantity:E}
  | {event:"guildOutcome";outcome:GuildOutcome;contractKind:E}
  | {event:"royalOutcome";outcome:"declined"|"completed"}
  | {event:"royalPurchaseGoods";goods:E;quantity:E}
  | {event:"royalDeliverLetter";recipient:E}
  | {event:"royalNegotiateTreaty";nation:E}
  | {event:"royalDevelopAlliedPorts";ports:E}
  | {event:"royalDiscoverCuriosity"}
  | {event:"royalFindItem";item:E}
  | {event:"royalDefeatFleet";nation:E}
  | {event:"mirandaMilestone";milestone:Exclude<MirandaMilestone,"professorPurchase">}
  | {event:"professorPurchase";goods:E;quantity:E}
  | {event:"salvadorMilestone";milestone:SalvadorMilestone};

// Journal persistence still uses the game's existing numeric record fields.
// Apply their historical range constraint exactly once, at this boundary.
export function encodeStoryJournal<E>(entry:StoryJournalEntry<E>,read:(e:E)=>number):[kind:number,subject:number,price:number,quantity:number,detail:number] {
  const n=(e:E)=>read(e)&255;
  switch(entry.event){
    case "acceptLetterDelivery":return [13,n(entry.destination),0,0,n(entry.months)];
    case "acceptPirateHunt":return [14,n(entry.pirates),0,0,n(entry.months)];
    case "acceptDebtCollection":return [15,n(entry.debtorGivenNameIndex),n(entry.months),0,n(entry.debtorFamilyNameIndex)];
    case "acceptTransportContract":return [16,n(entry.destination),n(entry.months),n(entry.quantity),n(entry.goods)];
    case "acceptPurchaseContract":return [16,127,n(entry.months),n(entry.quantity),n(entry.goods)];
    case "guildOutcome":return [17,19+GUILD_OUTCOMES.indexOf(entry.outcome),0,0,n(entry.contractKind)];
    case "royalOutcome":return [18,entry.outcome==="declined"?19:20,0,0,0];
    case "royalPurchaseGoods":return [18,24,n(entry.quantity),0,n(entry.goods)];
    case "royalDeliverLetter":return [18,25,0,0,n(entry.recipient)];
    case "royalNegotiateTreaty":return [18,26,0,0,n(entry.nation)];
    case "royalDevelopAlliedPorts":return [18,27,0,0,n(entry.ports)];
    case "royalDiscoverCuriosity":return [18,28,0,0,0];
    case "royalFindItem":return [18,29,0,0,n(entry.item)];
    case "royalDefeatFleet":return [18,30,0,0,n(entry.nation)];
    case "mirandaMilestone":return [60,MIRANDA_MILESTONES.indexOf(entry.milestone),0,0,0];
    case "professorPurchase":return [60,22,n(entry.quantity),0,n(entry.goods)];
    case "salvadorMilestone":return [120,SALVADOR_MILESTONES.indexOf(entry.milestone),0,0,0];
  }
}
