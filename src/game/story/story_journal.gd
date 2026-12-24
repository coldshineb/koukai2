class_name Uw2StoryJournal
extends RefCounted
## Story journal event encoder

const MIRANDA_MILESTONES := ["signedProfessorContract","acceptedSphinxQuest","acceptedGrailQuest","acceptedPhantomFishQuest","acceptedNewWorldRuinsQuest","acceptedIndiaArtQuest","acceptedJadeBurialQuest","acceptedRareAnimalQuest","reportedSphinx","reportedGrail","reportedPhantomFish","reportedNazcaLines","reportedShivaStatue","reportedJadeBurial","reportedPlatypus","survivedJacobAttack","rescuedSalvador","deliveredSalvadorToAlgiers","rescuedCachupa","acceptedErnstSearch","foundErnst","reportedErnstSafe","professorPurchase","helpedProfessorMakeCurry","heardPietroInMassawa","reunitedPietroMassawa","beganPietroFameContest","acceptedGasparRescue","acceptedPangolinQuest","surpassedPietroFame","heardPietroInNewWorld","metPietroInNewWorld","beganSunStoneSearch","encounteredConquistadorLeader","metPietroInHavana","requestedSalvadorAttack","salvadorDefeatedConquistadors"]
const SALVADOR_MILESTONES := ["promotedWarrior","promotedChampion","promotedHero","beganPiracy","metLeonor","heardJacobInCeuta","heardAliStockholmDeparture","recalledToAlgiers","acceptedYorkFameContest","wonFameContestAcceptedAliHunt","lostFameContestAcceptedOttomanHunt","heardAliInNorthernEurope","plannedOttomanAmbush","missedAliDeadline","missedOttomanDeadline","reportedAliHunt","reportedOttomanHunt","plannedCatarinaAttack","catarinaEscaped","orderedShylockAttack","commissionedWolfCannon","encounteredOtto","heardGunpowderClue","metGaspar","wonGunpowderDuel","wolfCannonCompleted","attackedNicosia","defeatedShylock","orderedGunpowderDelivery","receivedScaleMap","obtainedDragonScale","obtainedFairyTear","receivedArmorMap","artifactsStolen","encounteredOttoFleet","encounteredIberianAlliance","obtainedLegendaryArmor","killedLeonorInDuel","drewLeonorDuel","foughtHilton","metGasparAgain","reunitedGasparLisbon","heardWolfKidnapped","rescuedWolf","heardYorkInNewWorld"]
const GUILD_OUTCOMES := ["declined","completed","completedLate","expired","spentCollectedDebt"]

static func encode_story_journal(entry: Dictionary, read_fn: Callable) -> Array:
	var ev := str(entry.get("event", ""))
	match ev:
		"acceptLetterDelivery":
			return [13, int(read_fn.call(entry["destination"])), 0, 0, int(read_fn.call(entry["months"]))]
		"acceptPirateHunt":
			return [14, int(read_fn.call(entry["pirates"])), 0, 0, int(read_fn.call(entry["months"]))]
		"acceptDebtCollection":
			return [15, int(read_fn.call(entry["debtorGivenNameIndex"])), int(read_fn.call(entry["months"])), 0, int(read_fn.call(entry["debtorFamilyNameIndex"]))]
		"acceptTransportContract":
			return [16, int(read_fn.call(entry["destination"])), int(read_fn.call(entry["months"])), int(read_fn.call(entry["quantity"])), int(read_fn.call(entry["goods"]))]
		"acceptPurchaseContract":
			return [16, 127, int(read_fn.call(entry["months"])), int(read_fn.call(entry["quantity"])), int(read_fn.call(entry["goods"]))]
		"guildOutcome":
			return [17, 19 + GUILD_OUTCOMES.find(str(entry.get("outcome", ""))), 0, 0, int(read_fn.call(entry["contractKind"]))]
		"royalOutcome":
			return [18, 19 if str(entry.get("outcome", "")) == "declined" else 20, 0, 0, 0]
		"royalPurchaseGoods":
			return [18, 24, int(read_fn.call(entry["quantity"])), 0, int(read_fn.call(entry["goods"]))]
		"royalDeliverLetter":
			return [18, 25, 0, 0, int(read_fn.call(entry["recipient"]))]
		"royalNegotiateTreaty":
			return [18, 26, 0, 0, int(read_fn.call(entry["nation"]))]
		"royalDevelopAlliedPorts":
			return [18, 27, 0, 0, int(read_fn.call(entry["ports"]))]
		"royalDiscoverCuriosity":
			return [18, 28, 0, 0, 0]
		"royalFindItem":
			return [18, 29, 0, 0, int(read_fn.call(entry["item"]))]
		"royalDefeatFleet":
			return [18, 30, 0, 0, int(read_fn.call(entry["nation"]))]
		"mirandaMilestone":
			return [60, MIRANDA_MILESTONES.find(str(entry.get("milestone", ""))), 0, 0, 0]
		"professorPurchase":
			return [60, 22, int(read_fn.call(entry["quantity"])), 0, int(read_fn.call(entry["goods"]))]
		"salvadorMilestone":
			return [120, SALVADOR_MILESTONES.find(str(entry.get("milestone", ""))), 0, 0, 0]
	return [0, 0, 0, 0, 0]

static func append_trade_log(st: Uw2GameState, kind: int, subject: int, price: int, quantity: int, detail: int) -> void:
	Uw2WorldHelpers.append_trade_log(st, st.globals(), kind, subject, price, quantity, detail)
