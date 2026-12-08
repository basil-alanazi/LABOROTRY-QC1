// Visibility aid only; the Worker independently authorizes the actual report.
export const canOpenSsiCharts = (session, client) =>
  client.isCloudflare && session?.role === "owner" && session?.username?.toLowerCase() === "yamin"
  && !session?.mustChangePassword;
