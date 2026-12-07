using System;
using System.Threading;
using System.Windows.Forms;

namespace CalorieOS
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            ApplicationConfiguration.Initialize();

            bool created;
            using (var mutex = new Mutex(true, "CalorieOS_Desktop_8F2A", out created))
            {
                if (!created)
                {
                    MessageBox.Show("热量管家已经在运行。", "热量管家", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                Application.Run(new MainForm());
            }
        }
    }
}
