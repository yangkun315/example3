const hre = require("hardhat");

// Sepolia 测试网的 Chainlink 价格预言机地址
const SEPOLIA_PRICE_FEEDS = {
  ETH_USD: "0x694AA1769357215DE4FAC081bf1f309aDC325306", // ETH/USD
  // 可以添加更多价格预言机地址
};

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("使用账户:", deployer.address);

  // 从环境变量或参数获取合约地址
  const auctionAddress = process.env.AUCTION_ADDRESS;
  if (!auctionAddress) {
    console.error("请设置 AUCTION_ADDRESS 环境变量");
    process.exit(1);
  }

  const NFTAuction = await hre.ethers.getContractFactory("NFTAuction");
  const nftAuction = NFTAuction.attach(auctionAddress);

  console.log("\n设置价格预言机...");

  // 设置以太坊价格预言机
  const network = await hre.ethers.provider.getNetwork();
  let ethPriceFeed;
  
  if (network.chainId === 11155111n) {
    // Sepolia 测试网
    ethPriceFeed = SEPOLIA_PRICE_FEEDS.ETH_USD;
  } else if (network.chainId === 31337n) {
    // Hardhat 本地网络，需要部署 Mock 价格预言机
    console.log("检测到本地网络，部署 Mock 价格预言机...");
    const MockPriceFeed = await hre.ethers.getContractFactory("MockV3Aggregator");
    const mockPriceFeed = await MockPriceFeed.deploy(8, 200000000000); // $2000
    await mockPriceFeed.waitForDeployment();
    ethPriceFeed = await mockPriceFeed.getAddress();
    console.log("Mock 价格预言机部署地址:", ethPriceFeed);
  } else {
    console.error("不支持的网络，请手动设置价格预言机地址");
    process.exit(1);
  }

  // 设置以太坊价格预言机
  console.log("设置 ETH/USD 价格预言机:", ethPriceFeed);
  const tx1 = await nftAuction.setPriceFeed(
    hre.ethers.ZeroAddress, // address(0) 表示以太坊
    ethPriceFeed
  );
  await tx1.wait();
  console.log("✓ ETH/USD 价格预言机设置成功");

  console.log("\n价格预言机设置完成！");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

