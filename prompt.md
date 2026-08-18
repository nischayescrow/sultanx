let's implement the scoreConfig module in admin backend as we have already implemented in user backend already.

admin backend:
built the scoreConfig module as same as user backend with basic CRUD apis as per admin frontend requirements.

after building the score-module and apis, do created test files and perform unit test(DTO) + E2E test on this module and give me summary

---

## lets build the admin page for scoreConfig from there admin can change the xp calculation parameters as per each game mode.

okay so now in xp calcultion in scroConfig module we have used the challenges in freeToPlay mode only we will use challenges to give user extra xp on win/low/draw.

for challenges we design the schema for Challenges so that admin can add, update, delete challenges so that based on active challenges players can play in gameplay and we can calculation xp for free to play gameMode based on active challenges.

suggest the schema for that.

---

in Challenge schema some modifications:

remove sortOrder, comparison, iconKey
rename maxAwardsPerMatch => maxXpPerMatch

FreeToPlay:
here in this gameMode user can enter existing freeToPlay rooms and play with other play no like race but just wonder on map and make drift on road to get the xp but here max xp is decided so used can not get more then that per day.

challenges exist only in free to play mode here if every few minute unity give popup for challenge to accept on free to play while gameplay so while in free to play users accepts the challenges the all thos player spawned to other location for challenge(60s) the we start the race between then and then user get xp as per his postion in challen condition or metric. eg drift score, longest drift.

1. drift score challenge: here user who score heighest driftscore in 60s won the challenge.

2. longest drift score challenge: here user who do longest deifts in seconds in 60s won the challenge.

just like this generate the challenges for free to play that we can give to user in free to play mode to make ut more exciting and challenging as per other game industry patteren.

## give me at least 10 challenges for now

from challenge schema
remove: durationSec, minPlayers, maxPlayers, other fields are perfect do not change them.
add one field: metaData:Record<string,any>. here in metaData we can store any other fields if need in future.

admin Backend:
build the admin module as per admin CRUD module take refrence from other modules and build it.

admin front0end:
as per backend also build the front end page too to make crud operations on challenge collection also follow the same pattern as other admin front-end pages for design and other structure.

---

Admin sync with User backend changes:

build plan to make changes in admin pane as per user backend some changes.

Priority 1 — Apply in admin (master data / CRUD)

assetData:
make appropriate changes as per user assetData schema as you have suggested.

gameData — no changes needed
season — not needed right now, will do in future
mission — not needed right now, will do in future

Priority 2 — admin shows / manages players
battlePassXp
UserAccStatus.DELETED = 2 - UserAccStatus must have 2 values as per admin, so change in user backend

match-player-data - not now, settled changes right now lives in seperate branch then main not deployed so we will do it later

mission-progress + mission-progress-transactions: not needed right now, will do in future

Priority 3 — Optional (admin schemas are intentionally minimal) - no needed right now.

as per previous report look at it and above my instruction and build plan to make changes in admin backend + front-end.

---

AssetData collection data modification:

i have attached the whole assetData production collections all 140 docs, i have choosed random default name for all assets just for testing now we have real assetName decided so i want to make changes in this 140 docs.

\*\*\*Importatn note: Do not change any document id, that might break backend so do not change anything unless i told you to, if you any confusion ask do not assume anything.

\*Note: I have share link of json file or might share any other file in this chat do one any modified json or collection we make make separate folder with docs in project folder(./) then create new json files in there any make future changes in it so that after all changes i will take it from that and then seed the mongoDb.

\*Note: name and descript must be all langauge as per current json data (en + ar)

above notes keep in mind this whole seed data modification.

let first go with car + car skin:
i am sharing the pdf file for this here:
here in. we have 4 car_model assets as per given sequence(0-4) from table 1-4 change:

for car_model
assetname: item name
description: item name + " car model"
rarity: Rarity

for car_skin:
assetname: item name
description: item name + " skin {number start from 1 to...}"
rarity: Rarity

we have total 4 skin here with assetId(0-3) so total 16 skins we have but in pdf have different data some car has 5 some have 3 including default(0 assetId).
So make changes as per pdf, go as per pdf sequest top to bottom and give me final car + car skin data as per pdf.

---

let start the Car accessories (it includes the multiple assetType like: exhaust_fx, etc..)

assetname: item name
description: item name + " car model"
rarity: Rarity
description: Description

here in assetData main file:

some assets count do not match with given in pdf file so create/delete sa per pdf file reference and
if created any new doc do not as \_id and assetId must start from 0 to as per pdf file count.

keep in mind note i already given earlier.

---

let start with :player identity assets

i hava attached the pdf file.

characters: we only need 2 so give first 2 do not create any

Title: we have total 20 existing title do not touch them or change them instead create new titles as per pdf.

---

let start with remaining assets:

attached the last pdf.

---

let generate the GameData docs for all assetData as per new assetDocs 185 docs.

Note: is any assetData id is linked to any existing gameData doc then do not touch gameData doc, but for any assetData doc gameData do not exist then create as per given below structure and values.

GameData sctructure: follow this structure as per new gameData docs we have to generate.
{
source: NumberInt('0'), // keep 0 for all assets because we will all 185 as default assets
assetRefId: ObjectId(''), // fill the assetId here from new docs array
quantity: NumberInt('1'), // keep always 1, we do not have any bundle or combo assets in new assetData docs but do not changes existing gameData docs.
isConsumable: false, // keeps same for all
isTradable: false, // keeps same for all
expiresAt: null, // keeps same for all
isActive: true, // keeps same for all
createdAt: ISODate('2026-08-07T10:02:19.723Z'), // keeps same for all
updatedAt: ISODate('2026-08-07T07:33:05.890Z') // keeps same for all
}

after this generate single gameData seed file for all gameData to import in mongoDb.

---

implemete changes in admin panel UI + backend:
achievement (+ progress), car, user : sycn schema with user backend and do changes in front-end and back-end as per new schema

match-player-data: compare again admin schema with user backend main branch only and make appropriate changes,
longestDriftTime => this change present in main, but these changes are not present settled, settledAt (+ index) in main currently i think first check and let me know i will tell you what to do?

gamemode: remove DELETED = 2 from enum

asset-data: remove badge / mythic enum from admin
