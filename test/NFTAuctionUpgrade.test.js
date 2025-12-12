const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");

describe("NFTAuction 升级测试", function () {
  let nftAuctionV1;
  let nftAuctionV2;
  let myNFT;
  let priceFeedETH;
  let owner;
  let seller;
  let bidder1;

  beforeEach(async function () {
    [owner, seller, bidder1] = await ethers.getSigners();

    // 部署 NFT 合约
    const MyNFT = await ethers.getContractFactory("MyNFT");
    myNFT = await MyNFT.deploy(owner.address);

    // 部署 Mock 价格预言机
    const MockPriceFeed = await ethers.getContractFactory("MockV3Aggregator");
    priceFeedETH = await MockPriceFeed.deploy(8, 200000000000); // $2000

    // 部署 V1 版本
    const NFTAuctionV1 = await ethers.getContractFactory("NFTAuctionV1");
    nftAuctionV1 = await upgrades.deployProxy(
      NFTAuctionV1,
      [owner.address],
      { initializer: "initialize" }
    );

    // 设置价格预言机
    await nftAuctionV1.setPriceFeed(ethers.ZeroAddress, await priceFeedETH.getAddress());
  });

  describe("部署和初始化", function () {
    it("应该正确部署 V1 版本", async function () {
      expect(await nftAuctionV1.version()).to.equal("1.0.0");
    });

    it("应该正确设置所有者", async function () {
      expect(await nftAuctionV1.owner()).to.equal(owner.address);
    });
  });

  describe("升级到 V2", function () {
    it("应该成功升级到 V2 版本", async function () {
      const NFTAuctionV2 = await ethers.getContractFactory("NFTAuctionV2");
      nftAuctionV2 = await upgrades.upgradeProxy(
        await nftAuctionV1.getAddress(),
        NFTAuctionV2
      );

      // 初始化 V2
      await nftAuctionV2.initializeV2(250, owner.address); // 2.5% 手续费

      expect(await nftAuctionV2.version()).to.equal("2.0.0");
      expect(await nftAuctionV2.platformFeeRate()).to.equal(250);
      expect(await nftAuctionV2.platformFeeRecipient()).to.equal(owner.address);
    });

    it("升级后应该保留 V1 的数据", async function () {
      // 在 V1 中设置价格预言机
      await nftAuctionV1.setPriceFeed(ethers.ZeroAddress, await priceFeedETH.getAddress());

      // 升级到 V2
      const NFTAuctionV2 = await ethers.getContractFactory("NFTAuctionV2");
      nftAuctionV2 = await upgrades.upgradeProxy(
        await nftAuctionV1.getAddress(),
        NFTAuctionV2
      );
      await nftAuctionV2.initializeV2(250, owner.address);

      // 验证价格预言机设置仍然存在
      expect(await nftAuctionV2.priceFeeds(ethers.ZeroAddress)).to.equal(await priceFeedETH.getAddress());
    });
  });

  describe("V2 功能", function () {
    beforeEach(async function () {
      const NFTAuctionV2 = await ethers.getContractFactory("NFTAuctionV2");
      nftAuctionV2 = await upgrades.upgradeProxy(
        await nftAuctionV1.getAddress(),
        NFTAuctionV2
      );
      await nftAuctionV2.initializeV2(250, owner.address); // 2.5% 手续费
    });

    it("应该允许所有者更新手续费率", async function () {
      await expect(nftAuctionV2.setPlatformFeeRate(300))
        .to.emit(nftAuctionV2, "PlatformFeeUpdated")
        .withArgs(250, 300);

      expect(await nftAuctionV2.platformFeeRate()).to.equal(300);
    });

    it("应该允许所有者更新手续费接收地址", async function () {
      await expect(nftAuctionV2.setPlatformFeeRecipient(bidder1.address))
        .to.emit(nftAuctionV2, "PlatformFeeRecipientUpdated")
        .withArgs(owner.address, bidder1.address);

      expect(await nftAuctionV2.platformFeeRecipient()).to.equal(bidder1.address);
    });

    it("结束拍卖时应该收取平台手续费", async function () {
      // 创建拍卖
      await myNFT.connect(owner).mint(seller.address, "https://example.com/token/1");
      const tokenId = 0;
      await myNFT.connect(seller).approve(await nftAuctionV2.getAddress(), tokenId);
      
      const tx = await nftAuctionV2.connect(seller).createAuction(
          await myNFT.getAddress(),
        tokenId,
        3600,
        ethers.parseEther("1.0"),
        ethers.ZeroAddress
      );
      const receipt = await tx.wait();
      const event = receipt.logs.find(log => {
        try {
          return nftAuctionV2.interface.parseLog(log).name === "AuctionCreated";
        } catch {
          return false;
        }
      });
      const auctionId = nftAuctionV2.interface.parseLog(event).args.auctionId;

      // 出价
      const bidAmount = ethers.parseEther("2.0");
      await nftAuctionV2.connect(bidder1).bidWithETH(auctionId, { value: bidAmount });

      // 结束拍卖
      const sellerBalanceBefore = await ethers.provider.getBalance(seller.address);
      const platformBalanceBefore = await ethers.provider.getBalance(owner.address);
      
      await nftAuctionV2.connect(owner).endAuction(auctionId);

      const sellerBalanceAfter = await ethers.provider.getBalance(seller.address);
      const platformBalanceAfter = await ethers.provider.getBalance(owner.address);
      
      // 平台手续费 = 2.0 ETH * 2.5% = 0.05 ETH
      const platformFee = bidAmount * 250n / 10000n;
      const sellerAmount = bidAmount - platformFee;

      expect(sellerBalanceAfter - sellerBalanceBefore).to.be.closeTo(sellerAmount, ethers.parseEther("0.01"));
      expect(platformBalanceAfter - platformBalanceBefore).to.be.closeTo(platformFee, ethers.parseEther("0.01"));
    });
  });
});

