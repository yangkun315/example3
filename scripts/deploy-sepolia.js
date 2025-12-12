const hre = require("hardhat");

// Sepolia 测试网的 Chainlink 价格预言机地址
const SEPOLIA_PRICE_FEEDS = {
  ETH_USD: "0x694AA1769357215DE4FAC081bf1f309aDC325306", // ETH/USD
};

async function main() {
  const network = await hre.ethers.provider.getNetwork();
  if (network.chainId !== 11155111n) {
    console.error("此脚本仅用于 Sepolia 测试网");
    process.exit(1);
  }

  const [deployer] = await hre.ethers.getSigners();
  console.log("使用账户部署:", deployer.address);
  console.log("账户余额:", hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address)), "ETH");

  // 部署 NFT 合约
  console.log("\n部署 MyNFT 合约...");
  const MyNFT = await hre.ethers.getContractFactory("MyNFT");
  const myNFT = await MyNFT.deploy(deployer.address);
  await myNFT.waitForDeployment();
  const myNFTAddress = await myNFT.getAddress();
  console.log("MyNFT 部署地址:", myNFTAddress);

  // 部署可升级版本的拍卖合约
  console.log("\n部署 NFTAuctionV1 (UUPS) 合约...");
  const NFTAuctionV1 = await hre.ethers.getContractFactory("NFTAuctionV1");
  const nftAuctionV1 = await hre.upgrades.deployProxy(
    NFTAuctionV1,
    [deployer.address],
    { initializer: "initialize" }
  );
  await nftAuctionV1.waitForDeployment();
  const nftAuctionV1Address = await nftAuctionV1.getAddress();
  console.log("NFTAuctionV1 (代理) 部署地址:", nftAuctionV1Address);

  // 设置价格预言机
  console.log("\n设置价格预言机...");
  const tx = await nftAuctionV1.setPriceFeed(
    hre.ethers.ZeroAddress, // address(0) 表示以太坊
    SEPOLIA_PRICE_FEEDS.ETH_USD
  );
  await tx.wait();
  console.log("✓ ETH/USD 价格预言机设置成功");

  // 获取实现合约地址
  const implementationAddress = await hre.upgrades.erc1967.getImplementationAddress(nftAuctionV1Address);
  console.log("NFTAuctionV1 (实现) 地址:", implementationAddress);

  console.log("\n部署完成！");
  console.log("===========================================");
  console.log("合约地址汇总:");
  console.log("MyNFT:", myNFTAddress);
  console.log("NFTAuctionV1 (代理):", nftAuctionV1Address);
  console.log("NFTAuctionV1 (实现):", implementationAddress);
  console.log("\n可以在 Etherscan 上验证合约:");
  console.log("https://sepolia.etherscan.io/address/" + nftAuctionV1Address);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

