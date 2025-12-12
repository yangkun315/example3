const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("使用账户升级:", deployer.address);

  // 从环境变量或参数获取代理合约地址
  const proxyAddress = process.env.PROXY_ADDRESS;
  if (!proxyAddress) {
    console.error("请设置 PROXY_ADDRESS 环境变量");
    process.exit(1);
  }

  console.log("\n升级合约到 V2 版本...");
  console.log("代理地址:", proxyAddress);

  // 部署新的实现合约
  const NFTAuctionV2 = await hre.ethers.getContractFactory("NFTAuctionV2");
  const nftAuctionV2 = await hre.upgrades.upgradeProxy(proxyAddress, NFTAuctionV2);
  await nftAuctionV2.waitForDeployment();

  console.log("✓ 合约升级成功");

  // 获取新的实现合约地址
  const implementationAddress = await hre.upgrades.erc1967.getImplementationAddress(proxyAddress);
  console.log("新的实现合约地址:", implementationAddress);

  // 初始化 V2 版本
  const platformFeeRate = process.env.PLATFORM_FEE_RATE || 250; // 默认 2.5%
  const platformFeeRecipient = process.env.PLATFORM_FEE_RECIPIENT || deployer.address;

  console.log("\n初始化 V2 版本...");
  console.log("平台手续费率:", platformFeeRate, "(基点，100 = 1%)");
  console.log("手续费接收地址:", platformFeeRecipient);

  const tx = await nftAuctionV2.initializeV2(platformFeeRate, platformFeeRecipient);
  await tx.wait();

  console.log("✓ V2 版本初始化成功");
  console.log("当前版本:", await nftAuctionV2.version());
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

