// StackChan 网络配置
//
// 注意：固件启动时会自己探测设备身份，两台机器人烧同一份固件即可，
// 不需要在这里改 IP 再分别编译。
//
//   setup() 里先试 192.168.137.110，被占用就自动退到 .111：
//     空闲 → stu-a / .110 / stackchan-a
//     被占 → stu-b / .111 / stackchan-b
//
// 所以 STATIC_IP 和 MDNS_NAME 现在只是"第一台的默认值"，实际值由探测结果覆盖。
// 换电脑或换热点时，改下面这几项即可。

// 机器人要连的热点（Windows 移动热点，必须 2.4GHz）
#define WIFI_SSID     "StackChan-AP"
#define WIFI_PASSWORD "stackchan2024"

// 机器人自己的静态 IP（192.168.137.x 段），运行期会被自动探测覆盖
#define STATIC_IP     192, 168, 137, 110
#define GATEWAY_IP    192, 168, 137, 1
#define SUBNET_MASK   255, 255, 255, 0
#define DNS_IP        192, 168, 137, 1

// 电脑（运行服务端）的 IP，固件把触摸事件推到这个地址
#define CALLBACK_HOST "192.168.137.1"

// mDNS 主机名，实际值会被自动探测覆盖（stackchan-a / stackchan-b）
#define MDNS_NAME     "stackchan"
