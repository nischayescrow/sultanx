const COLLECTION = 'achievement-progress';
const INDEXES = [
  {
    key: { userId: 1, achievementId: 1 },
    options: { unique: true, name: 'userId_1_achievementId_1' },
  },
  {
    key: { achievementId: 1 },
    options: { name: 'achievementId_1' },
  },
  {
    key: { userId: 1, completedAt: 1 },
    options: { name: 'userId_1_completedAt_1' },
  },
];

const flushDedupeOperations = async (collection, operations) => {
  if (!operations.length) return;
  await collection.bulkWrite(operations, { ordered: false });
  operations.length = 0;
};

export const up = async (db) => {
  const collectionExists = await db
    .listCollections({ name: COLLECTION }, { nameOnly: true })
    .hasNext();

  if (!collectionExists) {
    await db.createCollection(COLLECTION);
  }

  const collection = db.collection(COLLECTION);
  const duplicateGroups = collection
    .aggregate(
      [
        {
          $group: {
            _id: { userId: '$userId', achievementId: '$achievementId' },
            ids: { $push: '$_id' },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
      ],
      { allowDiskUse: true },
    )
    .batchSize(250);

  const operations = [];
  for await (const group of duplicateGroups) {
    const documents = await collection
      .find({ _id: { $in: group.ids } })
      .sort({ progress: -1, completedAt: 1, updatedAt: -1, _id: 1 })
      .toArray();
    if (documents.length < 2) continue;

    const keeper = documents[0];
    const completedDates = documents
      .map((document) => document.completedAt)
      .filter((date) => date instanceof Date);
    const createdDates = documents
      .map((document) => document.createdAt)
      .filter((date) => date instanceof Date);
    const updatedDates = documents
      .map((document) => document.updatedAt)
      .filter((date) => date instanceof Date);

    operations.push({
      updateOne: {
        filter: { _id: keeper._id },
        update: {
          $set: {
            progress: Math.max(
              0,
              ...documents.map((document) =>
                Number.isFinite(document.progress) ? document.progress : 0,
              ),
            ),
            completedAt: completedDates.length
              ? new Date(
                  Math.min(...completedDates.map((date) => date.getTime())),
                )
              : null,
            ...(createdDates.length
              ? {
                  createdAt: new Date(
                    Math.min(...createdDates.map((date) => date.getTime())),
                  ),
                }
              : {}),
            ...(updatedDates.length
              ? {
                  updatedAt: new Date(
                    Math.max(...updatedDates.map((date) => date.getTime())),
                  ),
                }
              : {}),
          },
        },
      },
    });
    operations.push({
      deleteMany: {
        filter: {
          _id: { $in: documents.slice(1).map((document) => document._id) },
        },
      },
    });

    if (operations.length >= 500) {
      await flushDedupeOperations(collection, operations);
    }
  }
  await flushDedupeOperations(collection, operations);

  for (const index of INDEXES) {
    await collection.createIndex(index.key, index.options);
  }
};

export const down = async (db) => {
  const collectionExists = await db
    .listCollections({ name: COLLECTION }, { nameOnly: true })
    .hasNext();
  if (!collectionExists) return;

  const collection = db.collection(COLLECTION);
  const existingIndexes = await collection.indexes();
  const existingNames = new Set(existingIndexes.map((index) => index.name));

  for (const { options } of [...INDEXES].reverse()) {
    if (existingNames.has(options.name)) {
      await collection.dropIndex(options.name);
    }
  }
};
