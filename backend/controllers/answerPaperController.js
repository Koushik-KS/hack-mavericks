import {
  createAnswerPaperSession,
  deleteOwnedAnswerPaperSession,
  formatAnswerPaperMarkdownReport,
  getOwnedAnswerPaperSession,
  listAnswerPaperSessions,
  reevaluateAnswerPaperSession,
} from '../services/answerPaperService.js';

export async function analyzeAnswerPaper(req, res, next) {
  try {
    const questionPaperFile = req.files?.questionPaper?.[0] || null;
    const answerSheetFiles = req.files?.answerSheets || [];
    const { title } = req.body || {};

    const session = await createAnswerPaperSession(req.user._id, {
      title,
      questionPaperFile,
      answerSheetFiles,
    });

    return res.status(201).json({
      success: true,
      message: 'Files uploaded. Answer paper evaluation started.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAnswerPaperSessions(req, res, next) {
  try {
    const sessions = await listAnswerPaperSessions(req.user._id);
    return res.status(200).json({
      success: true,
      data: { sessions },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAnswerPaperById(req, res, next) {
  try {
    const session = await getOwnedAnswerPaperSession(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function reevaluateAnswerPaper(req, res, next) {
  try {
    const session = await reevaluateAnswerPaperSession(req.user._id, req.params.sessionId);
    return res.status(202).json({
      success: true,
      message: 'Re-evaluation started.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function exportAnswerPaperReport(req, res, next) {
  try {
    const session = await getOwnedAnswerPaperSession(req.user._id, req.params.sessionId);
    const format = String(req.query.format || 'markdown').toLowerCase();
    const safeTitle = (session.title || 'answer-paper-report')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 60);

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.json"`);
      return res.status(200).send(JSON.stringify(session, null, 2));
    }

    const markdown = formatAnswerPaperMarkdownReport(session);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.md"`);
    return res.status(200).send(markdown);
  } catch (error) {
    return next(error);
  }
}

export async function deleteAnswerPaper(req, res, next) {
  try {
    const result = await deleteOwnedAnswerPaperSession(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      message: 'Answer paper session deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
