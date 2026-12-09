import { z } from "zod";

/** Request body for adding a comment (owner routes and share-link routes). */
export const commentBodySchema = z.strictObject({
  /** Table or column id the comment is about; null for the whole schema. */
  target: z.string().max(64).nullable().default(null),
  body: z.string().trim().min(1, "Comment is empty.").max(2000, "Comment is too long (max 2000 characters)."),
  /** Display name for guests commenting through a link. */
  authorName: z.string().trim().max(60).optional(),
});
