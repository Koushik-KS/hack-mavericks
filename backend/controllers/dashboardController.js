import { getUserDashboardData } from '../services/dashboardService.js';

export async function getDashboard(req, res, next) {
  try {
    const dashboardData = await getUserDashboardData(req.user);

    return res.status(200).json({
      success: true,
      data: dashboardData,
    });
  } catch (error) {
    return next(error);
  }
}
