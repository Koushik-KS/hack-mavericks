import { deleteLibraryItem, getUserLibraryItems } from '../services/libraryService.js';

export async function getLibrary(req, res, next) {
  try {
    const data = await getUserLibraryItems(req.user._id, req.query || {});
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
}

export async function removeLibraryItem(req, res, next) {
  try {
    const force = String(req.query.force || '').toLowerCase() === 'true';
    const result = await deleteLibraryItem(
      req.user._id,
      req.params.category,
      req.params.itemId,
      { force }
    );
    return res.status(200).json({
      success: true,
      message: 'Library item removed.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
