import * as z from "zod";

export const SeasonFormSchema = z
  .object({
    seasonId: z.number().int().min(1),
    nameEn: z.string().min(1, "Name is required"),
    nameAr: z.string().optional(),
    startDate: z.string().min(1),
    endDate: z.string().min(1),
    totalWeeks: z.number().int().min(1),
    isActive: z.boolean(),
  })
  .refine((d) => new Date(d.endDate) > new Date(d.startDate), {
    message: "End date must be after start date",
    path: ["endDate"],
  });

export type SeasonFormType = z.infer<typeof SeasonFormSchema>;

export const seasonDefaultValues: SeasonFormType = {
  seasonId: 2,
  nameEn: "Demo Season",
  nameAr: "",
  startDate: new Date().toISOString().slice(0, 10),
  endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10),
  totalWeeks: 2,
  // Activating a season deactivates the live one, so it must be opted into.
  isActive: false,
};

export const toSeasonPayload = (data: SeasonFormType) => ({
  seasonId: data.seasonId,
  name: { en: data.nameEn, ...(data.nameAr ? { ar: data.nameAr } : {}) },
  startDate: new Date(data.startDate).toISOString(),
  endDate: new Date(data.endDate).toISOString(),
  totalWeeks: data.totalWeeks,
  isActive: data.isActive,
});
