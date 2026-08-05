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
