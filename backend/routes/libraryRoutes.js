import { Router } from 'express';
import { getLibrary, removeLibraryItem } from '../controllers/libraryController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getLibrary);
router.delete('/:category/:itemId', removeLibraryItem);

export default router;
