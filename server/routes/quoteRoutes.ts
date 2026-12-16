import { isValidObjectId } from 'mongoose';
import { Router, type Request, type Response } from 'express';
import Quote from '../models/Quote.js';
import { requireAdmin } from '../utils/adminAuth.js';

interface CreateQuoteBody {
  text?: string;
  author?: string;
  category?: string;
}

// Matches Express's ParamsDictionary so requireAdmin can share the handler's types.
type QuoteIdParams = Record<string, string>;

const router = Router();

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

router.get('/quotes', requireAdmin, async (_req: Request, res: Response) => {
  try {
    const quotes = await Quote.find().sort({ createdAt: -1, _id: -1 }).lean();
    return res.json(quotes);
  } catch {
    return res.status(500).json({ message: 'Unable to load quotes.' });
  }
});

router.post(
  '/quote',
  requireAdmin,
  async (req: Request<Record<string, never>, unknown, CreateQuoteBody>, res: Response) => {
    try {
      const { text, author, category } = req.body;

      if (!text?.trim()) {
        return res.status(400).json({ message: 'Quote text is required.' });
      }

      const quote = await Quote.create({
        text: text.trim(),
        author: author?.trim() || '',
        category: category?.trim() || ''
      });

      return res.status(201).json(quote);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({ message: 'This quote already exists.' });
      }

      return res.status(500).json({ message: 'Unable to create quote.' });
    }
  }
);

router.patch(
  '/quote/:id',
  requireAdmin,
  async (req: Request<QuoteIdParams, unknown, CreateQuoteBody>, res: Response) => {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid quote id.' });
    }

    const { text, author, category } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({ message: 'Quote text is required.' });
    }

    try {
      const quote = await Quote.findByIdAndUpdate(
        id,
        {
          text: text.trim(),
          author: typeof author === 'string' ? author.trim() : '',
          category: typeof category === 'string' ? category.trim() : ''
        },
        { new: true, runValidators: true }
      ).lean();

      if (!quote) {
        return res.status(404).json({ message: 'Quote not found.' });
      }

      return res.json(quote);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(409).json({ message: 'Another quote already has this text.' });
      }

      return res.status(500).json({ message: 'Unable to update quote.' });
    }
  }
);

router.delete('/quote/:id', requireAdmin, async (req: Request<QuoteIdParams>, res: Response) => {
  const { id } = req.params;
  if (!isValidObjectId(id)) {
    return res.status(400).json({ message: 'Invalid quote id.' });
  }

  try {
    const quote = await Quote.findByIdAndDelete(id).lean();
    if (!quote) {
      return res.status(404).json({ message: 'Quote not found.' });
    }

    return res.json({ message: 'Quote deleted.' });
  } catch {
    return res.status(500).json({ message: 'Unable to delete quote.' });
  }
});

router.get('/quote/random', async (_req: Request, res: Response) => {
  try {
    const [quote] = await Quote.aggregate<Array<{ text: string; author?: string; category?: string }>>([
      { $sample: { size: 1 } }
    ]);

    if (!quote) {
      return res.status(404).json({ message: 'No quotes found.' });
    }

    return res.json(quote);
  } catch {
    return res.status(500).json({ message: 'Unable to fetch quote.' });
  }
});

export default router;
